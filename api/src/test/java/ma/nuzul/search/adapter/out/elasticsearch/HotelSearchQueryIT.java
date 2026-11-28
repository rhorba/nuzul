package ma.nuzul.search.adapter.out.elasticsearch;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import io.micrometer.core.instrument.MeterRegistry;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.search.application.HotelDocument;
import ma.nuzul.search.application.HotelSearchIndex;
import ma.nuzul.search.application.HotelSearchQuery;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchHits;
import ma.nuzul.search.application.SearchProperties;
import ma.nuzul.search.application.SearchUnavailableException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

/**
 * Story 3.3: the search query against a real Elasticsearch, through the wired bean (breaker closed). Each test starts
 * from a fresh, empty aliased index.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@Timeout(120)
class HotelSearchQueryIT {

    private static final LocalDate DEC_10 = LocalDate.of(2026, 12, 10);
    private static final LocalDate DEC_12 = LocalDate.of(2026, 12, 12);

    @Autowired
    HotelSearchQuery query;

    @Autowired
    HotelSearchIndex index;

    @Autowired
    ElasticsearchClient client;

    @Autowired
    SearchProperties properties;

    @Autowired
    MeterRegistry meters;

    private String alias;

    @BeforeEach
    void freshIndex() throws IOException {
        alias = properties.alias();
        List<String> existing =
                client.indices().get(g -> g.index(alias + "-*").allowNoIndices(true)).indices().keySet().stream()
                        .toList();
        if (!existing.isEmpty()) {
            client.indices().delete(d -> d.index(existing));
        }
        index.ensureAliasExists();
    }

    @Test
    void keepsOnlyTheCity() throws IOException {
        var marrakech = hotel(1, "Marrakech", 4, List.of(), "500");
        index(marrakech, hotel(2, "Fes", 4, List.of(), "400"), hotel(3, "marrakech", 4, List.of(), "300"));

        assertThat(ids(query.search(criteria(Set.of(), Set.of(), null, 0, 20)))).containsExactly(marrakech.id());
    }

    @Test
    void keepsOnlyTheGivenStarsAndDropsUnrated() throws IOException {
        var four = hotel(1, "Marrakech", 4, List.of(), "500");
        var five = hotel(2, "Marrakech", 5, List.of(), "600");
        index(four, five, hotel(3, "Marrakech", 3, List.of(), "300"), hotel(4, "Marrakech", null, List.of(), "200"));

        assertThat(ids(query.search(criteria(Set.of(4, 5), Set.of(), null, 0, 20))))
                .containsExactly(four.id(), five.id());
    }

    @Test
    void requiresAllAmenities() throws IOException {
        var both = hotel(1, "Marrakech", 4, List.of("wifi", "pool", "spa"), "500");
        index(both, hotel(2, "Marrakech", 4, List.of("wifi"), "400"), hotel(3, "Marrakech", 4, List.of("pool"), "300"));

        assertThat(ids(query.search(criteria(Set.of(), Set.of("wifi", "pool"), null, 0, 20))))
                .containsExactly(both.id());
    }

    @Test
    void excludesHotelsWithoutAPriceInTheCheckInMonth() throws IOException {
        var priced = hotel(1, "Marrakech", 4, List.of(), "500");
        var januaryOnly = new HotelDocument(
                id(2), "January", "Marrakech", null, null, 4, List.of(), Map.of("2027-01", new BigDecimal("100")));
        var unpriced = new HotelDocument(id(3), "Unpriced", "Marrakech", null, null, 4, List.of(), Map.of());
        index(priced, januaryOnly, unpriced);

        assertThat(ids(query.search(criteria(Set.of(), Set.of(), null, 0, 20)))).containsExactly(priced.id());
    }

    @Test
    void maxPriceIsAnInclusivePreFilterOnTheMonthPrice() throws IOException {
        var cheap = hotel(1, "Marrakech", 4, List.of(), "499.99");
        var atMax = hotel(2, "Marrakech", 4, List.of(), "500.00");
        index(cheap, atMax, hotel(3, "Marrakech", 4, List.of(), "500.01"));

        assertThat(ids(query.search(criteria(Set.of(), Set.of(), new BigDecimal("500"), 0, 20))))
                .containsExactly(cheap.id(), atMax.id());
    }

    @Test
    void aStayCrossingIntoACheaperMonthPassesTheMaxPricePreFilter() throws IOException {
        var cheaperInJanuary = new HotelDocument(
                id(1),
                "Crossing",
                "Marrakech",
                null,
                null,
                4,
                List.of(),
                Map.of("2026-12", new BigDecimal("800"), "2027-01", new BigDecimal("300")));
        var pricyBothMonths = new HotelDocument(
                id(2),
                "Pricy",
                "Marrakech",
                null,
                null,
                4,
                List.of(),
                Map.of("2026-12", new BigDecimal("800"), "2027-01", new BigDecimal("600")));
        index(cheaperInJanuary, pricyBothMonths);
        var newYear = new SearchCriteria(
                "Marrakech",
                LocalDate.of(2026, 12, 30),
                LocalDate.of(2027, 1, 3),
                2,
                1,
                null,
                new BigDecimal("500"),
                Set.of(),
                Set.of(),
                0,
                20);

        assertThat(ids(query.search(newYear))).containsExactly(cheaperInJanuary.id());
    }

    @Test
    void maxPriceKeepsAHotelPricedExactlyAtABoundThatFloorsInFloatingPoint() throws IOException {
        var atBound = hotel(1, "Marrakech", 4, List.of(), "1.13");
        index(atBound, hotel(2, "Marrakech", 4, List.of(), "1.14"));

        assertThat(ids(query.search(criteria(Set.of(), Set.of(), new BigDecimal("1.13"), 0, 20))))
                .containsExactly(atBound.id());
    }

    @Test
    void aMissingAliasIsAnOutageNotABug() throws IOException {
        List<String> concrete =
                client.indices().get(g -> g.index(alias + "-*").allowNoIndices(true)).indices().keySet().stream()
                        .toList();
        client.indices().delete(d -> d.index(concrete));
        try {
            assertThatThrownBy(() -> query.search(criteria(Set.of(), Set.of(), null, 0, 20)))
                    .isInstanceOf(SearchUnavailableException.class);
        } finally {
            index.ensureAliasExists();
        }
    }

    @Test
    void sortsByMonthPriceThenId() throws IOException {
        var expensive = hotel(1, "Marrakech", 4, List.of(), "900");
        var tieB = hotel(0xb, "Marrakech", 4, List.of(), "300");
        var tieA = hotel(0xa, "Marrakech", 4, List.of(), "300");
        var cheapest = hotel(5, "Marrakech", 4, List.of(), "120.50");
        index(expensive, tieB, tieA, cheapest);

        SearchHits hits = query.search(criteria(Set.of(), Set.of(), null, 0, 20));

        assertThat(ids(hits)).containsExactly(cheapest.id(), tieA.id(), tieB.id(), expensive.id());
        assertThat(hits.hasMore()).isFalse();
        // The document comes back whole.
        assertThat(hits.hotels().getFirst()).isEqualTo(cheapest);
    }

    @Test
    void pagesWithHasMore() throws IOException {
        var h1 = hotel(1, "Marrakech", 4, List.of(), "100");
        var h2 = hotel(2, "Marrakech", 4, List.of(), "200");
        var h3 = hotel(3, "Marrakech", 4, List.of(), "300");
        var h4 = hotel(4, "Marrakech", 4, List.of(), "400");
        var h5 = hotel(5, "Marrakech", 4, List.of(), "500");
        index(h1, h2, h3, h4, h5);

        SearchHits first = query.search(criteria(Set.of(), Set.of(), null, 0, 2));
        SearchHits second = query.search(criteria(Set.of(), Set.of(), null, 1, 2));
        SearchHits last = query.search(criteria(Set.of(), Set.of(), null, 2, 2));
        SearchHits exact = query.search(criteria(Set.of(), Set.of(), null, 0, 5));

        assertThat(ids(first)).containsExactly(h1.id(), h2.id());
        assertThat(first.hasMore()).isTrue();
        assertThat(ids(second)).containsExactly(h3.id(), h4.id());
        assertThat(second.hasMore()).isTrue();
        assertThat(ids(last)).containsExactly(h5.id());
        assertThat(last.hasMore()).isFalse();
        assertThat(exact.hotels()).hasSize(5);
        assertThat(exact.hasMore()).isFalse();
    }

    @Test
    void aMonthNoHotelIsPricedForFindsNothingWithoutError() throws IOException {
        index(hotel(1, "Marrakech", 4, List.of(), "500"));
        var march = new SearchCriteria(
                "Marrakech",
                LocalDate.of(2027, 3, 1),
                LocalDate.of(2027, 3, 3),
                2,
                1,
                null,
                new BigDecimal("1000"),
                Set.of(),
                Set.of(),
                0,
                20);

        SearchHits hits = query.search(march);

        assertThat(hits.hotels()).isEmpty();
        assertThat(hits.hasMore()).isFalse();
    }

    @Test
    void theSearchBreakerIsExposedToMicrometer() {
        assertThat(meters.find("resilience4j.circuitbreaker.state")
                        .tag("name", "search")
                        .gauges())
                .isNotEmpty();
    }

    private void index(HotelDocument... hotels) throws IOException {
        for (HotelDocument hotel : hotels) {
            index.upsert(hotel);
        }
        client.indices().refresh(r -> r.index(alias));
    }

    private static SearchCriteria criteria(
            Set<Integer> stars, Set<String> amenities, @Nullable BigDecimal maxPrice, int page, int size) {
        return new SearchCriteria("Marrakech", DEC_10, DEC_12, 2, 1, null, maxPrice, stars, amenities, page, size);
    }

    private static List<UUID> ids(SearchHits hits) {
        return hits.hotels().stream().map(HotelDocument::id).toList();
    }

    private static UUID id(int n) {
        return new UUID(0, n);
    }

    /** Priced in December 2026 (the check-in month) and, more cheaply, November: only December may count. */
    private static HotelDocument hotel(
            int n, String city, @Nullable Integer stars, List<String> amenities, String decemberPrice) {
        return new HotelDocument(
                id(n),
                "Hotel " + n,
                city,
                31.6,
                -8.0,
                stars,
                amenities,
                Map.of("2026-12", new BigDecimal(decemberPrice), "2026-11", new BigDecimal("1.00")));
    }
}
