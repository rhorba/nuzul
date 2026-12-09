package ma.nuzul.search.adapter.out.elasticsearch;

import co.elastic.clients.elasticsearch.ElasticsearchAsyncClient;
import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch._types.ElasticsearchException;
import co.elastic.clients.elasticsearch._types.FieldValue;
import co.elastic.clients.elasticsearch._types.SortOrder;
import co.elastic.clients.elasticsearch._types.mapping.FieldType;
import co.elastic.clients.elasticsearch._types.query_dsl.BoolQuery;
import co.elastic.clients.elasticsearch.core.SearchResponse;
import co.elastic.clients.elasticsearch.core.search.Hit;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import ma.nuzul.search.application.HotelDocument;
import ma.nuzul.search.application.HotelSearchQuery;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchHits;
import ma.nuzul.search.application.SearchUnavailableException;
import org.jspecify.annotations.Nullable;

/**
 * {@link HotelSearchQuery} on the Elasticsearch Java client (story 3.3), against the alias.
 *
 * <p><b>Filters.</b> Everything is a {@code bool} filter (no scoring): {@code term} city, {@code terms} stars when
 * given, one {@code term} per amenity (all required), and {@code exists} on {@code minPriceByMonth.<yyyy-MM of
 * checkIn>} (the check-in night needs a rate, so a hotel without one that month cannot take the stay).
 *
 * <p><b>Max price pre-filter.</b> A month's price is the cheapest nightly rate of any room type that month, so a
 * stay's nightly price per room (its average over the nights) is at least the lowest of those prices over the months
 * its nights [checkIn, checkOut) fall in. A hotel can therefore only match {@code maxPrice} when SOME month touched by
 * the stay has a price at or below it: a {@code bool should} of one {@code range lte} per touched month, at least one
 * required (a stay is at most 30 nights, so one or two months). The check-in month alone would wrongly drop a stay
 * crossing into a cheaper month. The bound is widened by {@value #PRICE_SLACK} MAD because {@code scaled_float}
 * turns it into cents in floating point and floors them ({@code 1.13 * 100} is {@code 112.99...}, i.e. 112, which
 * would drop a hotel priced exactly 1.13). The filter is coarse on purpose: the exact bounds are checked against
 * Postgres totals by the caller.
 *
 * <p><b>Min price pre-filter.</b> The mirror image, on {@code maxPriceByMonth} (the dearest nightly rate of any room
 * type that month). A room type's nightly price for the stay is the average of its nightly rates, so it can only reach
 * {@code minPrice} when some night's rate does, and that night's month has a dearest rate at least as high. A hotel is
 * therefore kept when SOME touched month has {@code maxPriceByMonth >= minPrice}: one {@code range gte} per touched
 * month in a {@code bool should}, at least one required. Without it, paging by the cheapest price would fill the first
 * pages with hotels the caller then drops entirely, answering an empty page with {@code hasMore}. The bound is lowered
 * by the same {@value #PRICE_SLACK} MAD, as {@code scaled_float} rounds a lower bound up ({@code 1.1 * 100} is
 * {@code 110.00...01}, i.e. 111, which would drop a hotel priced exactly 1.10). One more {@code should} clause keeps
 * old-shape priced documents: no {@code maxPriceByMonth} for any touched month but a {@code minPriceByMonth} for at
 * least one. Indices created before that field have such documents until their next change or the next reindex, and
 * dropping them would hide hotels that may well match. A current document always carries both prices for a month or
 * neither, so one unpriced in the touched months is not kept by this clause. The caller still checks the exact bound.
 *
 * <p><b>Order and paging.</b> Sorted by the check-in month's price, then {@code id} (keyword) so equal prices page
 * deterministically. One hit more than the page is read to tell whether more follow; total hits are not tracked. A
 * month no document has a price for is unmapped: {@code exists} then matches nothing, and the sort's
 * {@code unmapped_type: double} keeps the request valid ({@code scaled_float} is refused there: it would need a
 * scaling factor).
 *
 * <p><b>Bounded latency.</b> The search runs on the async client (same transport, so the same connection pool) and the
 * caller waits at most the query timeout, instead of the client-wide socket timeout the indexer keeps. On timeout the
 * future is cancelled, which aborts the HTTP exchange, and the search fails as an outage
 * ({@link SearchUnavailableException}), which the circuit breaker records. A per-request {@code RequestConfig}
 * response timeout was tried first and does not work: the Rest5 client's async HttpClient 5 ignores it (found with a
 * manual probe: a 300 ms config waited 8 s). No extra thread pool is involved: the I/O reactor completes the future.
 * An interrupt while waiting is treated as an outage too (the breaker records it); acceptable, as it only happens on
 * shutdown.
 *
 * <p><b>Failures</b> are classified like every other call of this adapter ({@link ElasticsearchHotelSearchIndex#call}),
 * plus one: a missing alias ({@code index_not_found_exception}: Elasticsearch wiped, or up after the startup
 * bootstrap) is a {@link SearchUnavailableException} too, so public search degrades to Postgres instead of failing
 * while the indexer or a reindex recreates the alias.
 */
class ElasticsearchHotelSearchQuery implements HotelSearchQuery {

    static final String PRICE_FIELD_PREFIX = "minPriceByMonth.";

    static final String MAX_PRICE_FIELD_PREFIX = "maxPriceByMonth.";

    /** Half a cent: absorbs the floating-point rounding of a {@code scaled_float} range bound, either way. */
    static final String PRICE_SLACK = "0.005";

    private static final BigDecimal SLACK = new BigDecimal(PRICE_SLACK);

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyy-MM");

    private final ElasticsearchAsyncClient client;
    private final String alias;
    private final long timeoutNanos;

    ElasticsearchHotelSearchQuery(ElasticsearchClient client, String alias, Duration queryTimeout) {
        this.client = new ElasticsearchAsyncClient(client._transport(), client._transportOptions());
        this.alias = alias;
        this.timeoutNanos = queryTimeout.toNanos();
    }

    @Override
    @SuppressWarnings("rawtypes")
    public SearchHits search(SearchCriteria criteria) {
        String priceField = priceField(YearMonth.from(criteria.checkIn()));
        BoolQuery filters = filters(criteria);
        SearchResponse<Map> response;
        try {
            response = ElasticsearchHotelSearchIndex.call(() -> await(client.search(
                    s -> s.index(alias)
                            .query(q -> q.bool(filters))
                            .sort(o -> o.field(f ->
                                    f.field(priceField).order(SortOrder.Asc).unmappedType(FieldType.Double)))
                            .sort(o -> o.field(f -> f.field("id").order(SortOrder.Asc)))
                            .from(criteria.offset())
                            .size(criteria.size() + 1)
                            .trackTotalHits(t -> t.enabled(false)),
                    Map.class)));
        } catch (ElasticsearchException e) {
            if (ElasticsearchHotelSearchIndex.isIndexNotFound(e)) {
                throw new SearchUnavailableException("Search alias '" + alias + "' does not exist", e);
            }
            throw e;
        }
        List<HotelDocument> hotels = response.hits().hits().stream()
                .map(Hit::source)
                .map(ElasticsearchHotelSearchQuery::document)
                .toList();
        boolean hasMore = hotels.size() > criteria.size();
        return new SearchHits(hasMore ? hotels.subList(0, criteria.size()) : hotels, hasMore);
    }

    /**
     * Waits at most the query timeout. On timeout or interrupt the future is cancelled, which aborts the HTTP exchange
     * (the transport's future cancels the low-level request), and an {@link IOException} is thrown so
     * {@link ElasticsearchHotelSearchIndex#call} classifies it as an outage. A failed future rethrows its own cause.
     */
    private <T> T await(CompletableFuture<T> future) throws IOException {
        try {
            return future.get(timeoutNanos, TimeUnit.NANOSECONDS);
        } catch (TimeoutException e) {
            future.cancel(true);
            throw new SocketTimeoutException("Elasticsearch search exceeded "
                    + Duration.ofNanos(timeoutNanos).toMillis() + " ms");
        } catch (InterruptedException e) {
            future.cancel(true);
            Thread.currentThread().interrupt();
            throw new InterruptedIOException("interrupted while waiting for Elasticsearch");
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            while (cause instanceof CompletionException && cause.getCause() != null) {
                cause = cause.getCause();
            }
            if (cause instanceof IOException io) {
                throw io;
            }
            if (cause instanceof RuntimeException runtime) {
                throw runtime;
            }
            if (cause instanceof Error error) {
                throw error;
            }
            throw new IOException(cause);
        }
    }

    /** Every filter of the search, as described in the class comment. */
    static BoolQuery filters(SearchCriteria criteria) {
        return BoolQuery.of(b -> filters(b, criteria, priceField(YearMonth.from(criteria.checkIn()))));
    }

    private static BoolQuery.Builder filters(BoolQuery.Builder b, SearchCriteria criteria, String priceField) {
        b.filter(f -> f.term(t -> t.field("city").value(criteria.city())));
        if (!criteria.stars().isEmpty()) {
            List<FieldValue> stars =
                    criteria.stars().stream().sorted().map(FieldValue::of).toList();
            b.filter(f -> f.terms(t -> t.field("stars").terms(v -> v.value(stars))));
        }
        criteria.amenities().stream()
                .sorted()
                .forEach(amenity ->
                        b.filter(f -> f.term(t -> t.field("amenities").value(amenity))));
        b.filter(f -> f.exists(e -> e.field(priceField)));
        BigDecimal maxPrice = criteria.maxPrice();
        if (maxPrice != null) {
            double bound = maxPrice.add(SLACK).doubleValue();
            b.filter(f -> f.bool(any -> {
                stayMonths(criteria)
                        .forEach(month -> any.should(s -> s.range(
                                r -> r.number(n -> n.field(priceField(month)).lte(bound)))));
                return any.minimumShouldMatch("1");
            }));
        }
        BigDecimal minPrice = criteria.minPrice();
        if (minPrice != null) {
            double bound = minPrice.subtract(SLACK).doubleValue();
            List<YearMonth> months = stayMonths(criteria);
            List<String> maxFields = months.stream()
                    .map(ElasticsearchHotelSearchQuery::maxPriceField)
                    .toList();
            List<String> minFields = months.stream()
                    .map(ElasticsearchHotelSearchQuery::priceField)
                    .toList();
            b.filter(f -> f.bool(any -> {
                maxFields.forEach(field -> any.should(
                        s -> s.range(r -> r.number(n -> n.field(field).gte(bound)))));
                any.should(s -> s.bool(oldAndPriced -> {
                    maxFields.forEach(field -> oldAndPriced.mustNot(m -> m.exists(e -> e.field(field))));
                    minFields.forEach(field -> oldAndPriced.should(m -> m.exists(e -> e.field(field))));
                    return oldAndPriced.minimumShouldMatch("1");
                }));
                return any.minimumShouldMatch("1");
            }));
        }
        return b;
    }

    /** The months the stay's nights [checkIn, checkOut) fall in, in order. */
    static List<YearMonth> stayMonths(SearchCriteria criteria) {
        var months = new ArrayList<YearMonth>();
        YearMonth last = YearMonth.from(criteria.checkOut().minusDays(1));
        for (YearMonth month = YearMonth.from(criteria.checkIn()); !month.isAfter(last); month = month.plusMonths(1)) {
            months.add(month);
        }
        return months;
    }

    private static String priceField(YearMonth month) {
        return PRICE_FIELD_PREFIX + MONTH.format(month);
    }

    private static String maxPriceField(YearMonth month) {
        return MAX_PRICE_FIELD_PREFIX + MONTH.format(month);
    }

    /** The reverse of {@link ElasticsearchHotelSearchIndex#source}: prices back to two decimals, as written. */
    @SuppressWarnings("unchecked")
    static HotelDocument document(@Nullable Map source) {
        if (source == null) {
            throw new IllegalStateException("search hit without _source");
        }
        Map<String, Object> fields = source;
        Map<String, Object> location = (Map<String, Object>) fields.get("location");
        Number stars = (Number) fields.get("stars");
        return new HotelDocument(
                UUID.fromString((String) fields.get("id")),
                (String) fields.get("name"),
                (String) fields.get("city"),
                location == null ? null : ((Number) location.get("lat")).doubleValue(),
                location == null ? null : ((Number) location.get("lon")).doubleValue(),
                stars == null ? null : stars.intValue(),
                (List<String>) fields.getOrDefault("amenities", List.of()),
                prices(fields, "minPriceByMonth"),
                prices(fields, "maxPriceByMonth"));
    }

    /** One month-price object of a hit, back to two decimals; empty when absent (a document from before the field). */
    @SuppressWarnings("unchecked")
    private static Map<String, BigDecimal> prices(Map<String, Object> fields, String name) {
        var prices = new LinkedHashMap<String, BigDecimal>();
        ((Map<String, Object>) fields.getOrDefault(name, Map.of()))
                .forEach((month, price) ->
                        prices.put(month, new BigDecimal(price.toString()).setScale(2, RoundingMode.HALF_UP)));
        return prices;
    }
}
