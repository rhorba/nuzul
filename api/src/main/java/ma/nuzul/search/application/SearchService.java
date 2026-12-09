package ma.nuzul.search.application;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import ma.nuzul.catalog.HotelSnapshot;
import ma.nuzul.catalog.RoomTypeCapacity;
import ma.nuzul.catalog.SearchableRoomTypes;
import ma.nuzul.inventory.StayAvailability;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Public hotel search (story 3.3): the index picks and orders a page of candidates, Postgres decides what is shown.
 *
 * <ol>
 *   <li><b>Candidates.</b> One page from {@link HotelSearchQuery}, cheapest month price first. When it throws
 *       {@link SearchUnavailableException} (cluster down, or the circuit breaker in front of it open), the page comes
 *       from {@link SearchableRoomTypes#activeInCity} instead, by name, without the amenity filter, and the result is
 *       {@code degraded}. Any other failure is a bug and propagates.
 *   <li><b>Fit.</b> One {@link SearchableRoomTypes#byHotel} call for the page; a room type fits when
 *       {@code capacity * rooms >= guests}.
 *   <li><b>Price.</b> One {@link StayAvailability#stayTotals} call for every fitting room type of the page: the exact
 *       NUMERIC stay total, only for room types free and priced every night.
 *   <li><b>Filter.</b> Per priced room type, {@code nightly = total / (nights * rooms)} to cents, half-up; only room
 *       types with {@code minPrice <= nightly <= maxPrice} (inclusive, each bound optional) stay. The index only
 *       pre-filtered on the months' cheapest and dearest rates, so this is the exact check.
 *   <li><b>Pick.</b> Per hotel, the in-range room type with the lowest total (on a tie, the first in catalog order,
 *       which is ascending id): a hotel whose cheapest room is under {@code minPrice} still shows with a pricier room
 *       in range. A hotel with none is dropped, so a page can be short; {@code hasMore} still reflects the candidate
 *       source, not what survived.
 * </ol>
 *
 * <p>Every search is timed as {@code search.latency}, failed ones included, tagged {@code degraded} (whether the
 * Postgres fallback was taken) and {@code outcome=success|error}. A fallback is logged at DEBUG only: the breaker logs
 * its state changes, so an outage does not log once per request.
 */
@Service
class SearchService implements SearchUseCase {

    static final String LATENCY = "search.latency";

    private static final Logger log = LoggerFactory.getLogger(SearchService.class);

    private final HotelSearchQuery query;
    private final SearchableRoomTypes roomTypes;
    private final StayAvailability availability;

    /** Indexed [degraded ? 1 : 0][success ? 1 : 0]: four fixed series, no per-request tag values. */
    private final Timer[][] latency = new Timer[2][2];

    SearchService(
            HotelSearchQuery query,
            SearchableRoomTypes roomTypes,
            StayAvailability availability,
            MeterRegistry meters) {
        this.query = query;
        this.roomTypes = roomTypes;
        this.availability = availability;
        for (int degraded = 0; degraded < 2; degraded++) {
            for (int success = 0; success < 2; success++) {
                latency[degraded][success] = Timer.builder(LATENCY)
                        .description("Public hotel search, candidates to priced page")
                        .tag("degraded", Boolean.toString(degraded == 1))
                        .tag("outcome", success == 1 ? "success" : "error")
                        .publishPercentileHistogram()
                        .register(meters);
            }
        }
    }

    @Override
    public SearchResult search(SearchCriteria criteria) {
        long start = System.nanoTime();
        boolean degraded = false;
        boolean success = false;
        try {
            Candidates candidates;
            try {
                SearchHits hits = query.search(criteria);
                candidates = new Candidates(
                        hits.hotels().stream().map(SearchService::candidate).toList(), hits.hasMore());
            } catch (SearchUnavailableException e) {
                degraded = true;
                log.debug("Search index unavailable, serving from Postgres: {}", e.getMessage());
                candidates = fromPostgres(criteria);
            }
            List<SearchResultItem> items = price(criteria, candidates.hotels());
            success = true;
            return new SearchResult(items, criteria.page(), criteria.size(), candidates.hasMore(), degraded);
        } finally {
            latency[degraded ? 1 : 0][success ? 1 : 0].record(System.nanoTime() - start, TimeUnit.NANOSECONDS);
        }
    }

    /**
     * The degraded page: {@code size} hotels from offset {@code page * size}, then, only when the page is full, the one
     * row after it to know whether more follow (offset {@code (page + 1) * size}, read as page of size 1).
     */
    private Candidates fromPostgres(SearchCriteria criteria) {
        List<HotelSnapshot> page =
                roomTypes.activeInCity(criteria.city(), criteria.stars(), criteria.page(), criteria.size());
        boolean hasMore = page.size() == criteria.size()
                && !roomTypes
                        .activeInCity(criteria.city(), criteria.stars(), criteria.offset() + criteria.size(), 1)
                        .isEmpty();
        return new Candidates(page.stream().map(SearchService::candidate).toList(), hasMore);
    }

    private List<SearchResultItem> price(SearchCriteria criteria, List<Candidate> hotels) {
        if (hotels.isEmpty()) {
            return List.of();
        }
        Map<UUID, List<RoomTypeCapacity>> roomTypesByHotel =
                roomTypes.byHotel(hotels.stream().map(Candidate::id).toList());
        var fitting = new LinkedHashMap<UUID, List<UUID>>();
        roomTypesByHotel.forEach((hotelId, capacities) -> fitting.put(
                hotelId,
                capacities.stream()
                        .filter(c -> PartyFit.fits(c.capacity(), criteria.rooms(), criteria.guests()))
                        .map(RoomTypeCapacity::roomTypeId)
                        .toList()));
        List<UUID> allFitting = fitting.values().stream().flatMap(List::stream).toList();
        if (allFitting.isEmpty()) {
            return List.of();
        }
        Map<UUID, BigDecimal> totals =
                availability.stayTotals(allFitting, criteria.checkIn(), criteria.checkOut(), criteria.rooms());
        BigDecimal roomNights =
                BigDecimal.valueOf(ChronoUnit.DAYS.between(criteria.checkIn(), criteria.checkOut()) * criteria.rooms());

        var items = new ArrayList<SearchResultItem>();
        for (Candidate hotel : hotels) {
            UUID cheapest = cheapestInRange(fitting.getOrDefault(hotel.id(), List.of()), totals, roomNights, criteria);
            if (cheapest == null) {
                continue;
            }
            BigDecimal total = totals.get(cheapest);
            items.add(new SearchResultItem(
                    hotel.id(),
                    hotel.name(),
                    hotel.city(),
                    hotel.stars(),
                    hotel.amenities(),
                    cheapest,
                    total,
                    nightly(total, roomNights)));
        }
        return items;
    }

    /**
     * The priced room type whose nightly price is within the criteria's bounds and whose total is the lowest; the first
     * in {@code roomTypeIds} order on a tie. Null when none qualifies.
     */
    private static @Nullable UUID cheapestInRange(
            List<UUID> roomTypeIds, Map<UUID, BigDecimal> totals, BigDecimal roomNights, SearchCriteria criteria) {
        UUID best = null;
        BigDecimal bestTotal = null;
        for (UUID roomTypeId : roomTypeIds) {
            BigDecimal total = totals.get(roomTypeId);
            if (total != null
                    && inRange(nightly(total, roomNights), criteria.minPrice(), criteria.maxPrice())
                    && (bestTotal == null || total.compareTo(bestTotal) < 0)) {
                best = roomTypeId;
                bestTotal = total;
            }
        }
        return best;
    }

    private static BigDecimal nightly(BigDecimal total, BigDecimal roomNights) {
        return total.divide(roomNights, 2, RoundingMode.HALF_UP);
    }

    private static boolean inRange(BigDecimal nightly, @Nullable BigDecimal min, @Nullable BigDecimal max) {
        return (min == null || nightly.compareTo(min) >= 0) && (max == null || nightly.compareTo(max) <= 0);
    }

    private static Candidate candidate(HotelDocument document) {
        return new Candidate(document.id(), document.name(), document.city(), document.stars(), document.amenities());
    }

    private static Candidate candidate(HotelSnapshot snapshot) {
        return new Candidate(snapshot.id(), snapshot.name(), snapshot.city(), snapshot.stars(), snapshot.amenities());
    }

    /** A hotel as shown in the result, whichever source it came from. */
    private record Candidate(
            UUID id, String name, String city, @Nullable Integer stars, List<String> amenities) {}

    private record Candidates(List<Candidate> hotels, boolean hasMore) {}
}
