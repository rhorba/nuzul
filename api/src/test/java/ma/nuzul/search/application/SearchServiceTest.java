package ma.nuzul.search.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import ma.nuzul.catalog.HotelSnapshot;
import ma.nuzul.catalog.RoomTypeCapacity;
import ma.nuzul.catalog.SearchableRoomTypes;
import ma.nuzul.inventory.StayAvailability;
import ma.nuzul.shared.error.DomainValidationException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** Story 3.3: merging index candidates with catalog capacities and exact Postgres stay totals. */
class SearchServiceTest {

    private static final LocalDate CHECK_IN = LocalDate.of(2026, 12, 10);
    private static final LocalDate CHECK_OUT = LocalDate.of(2026, 12, 13); // 3 nights

    private final FakeQuery query = new FakeQuery();
    private final FakeRoomTypes roomTypes = new FakeRoomTypes();
    private final FakeAvailability availability = new FakeAvailability();
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final SearchService service = new SearchService(query, roomTypes, availability, meters);

    @Test
    void picksTheCheapestFittingRoomTypePerHotelAndKeepsIndexOrder() {
        var riad = doc("Riad");
        var dar = doc("Dar");
        UUID riadSmall = id(1);
        UUID riadBig = id(2);
        UUID riadSuite = id(3);
        UUID darRoom = id(4);
        query.hits = new SearchHits(List.of(riad, dar), false);
        roomTypes.byHotel.put(riad.id(), List.of(cap(riadSmall, 1), cap(riadBig, 2), cap(riadSuite, 4)));
        roomTypes.byHotel.put(dar.id(), List.of(cap(darRoom, 2)));
        // 2 guests in 1 room: riadSmall is too small and must not even be priced.
        availability.totals.put(riadSmall, new BigDecimal("100.00"));
        availability.totals.put(riadBig, new BigDecimal("900.00"));
        availability.totals.put(riadSuite, new BigDecimal("600.00"));
        availability.totals.put(darRoom, new BigDecimal("1200.00"));

        SearchResult result = service.search(criteria(2, 1, null, null));

        assertThat(roomTypes.byHotelCalls).containsExactly(List.of(riad.id(), dar.id()));
        assertThat(availability.calls)
                .singleElement()
                .satisfies(ids -> assertThat(ids).containsExactlyInAnyOrder(riadBig, riadSuite, darRoom));
        assertThat(result.degraded()).isFalse();
        assertThat(result.items())
                .extracting(SearchResultItem::hotelId, SearchResultItem::roomTypeId, SearchResultItem::stayTotalMad)
                .containsExactly(
                        tuple(riad.id(), riadSuite, new BigDecimal("600.00")),
                        tuple(dar.id(), darRoom, new BigDecimal("1200.00")));
        SearchResultItem first = result.items().getFirst();
        assertThat(first.name()).isEqualTo("Riad");
        assertThat(first.city()).isEqualTo("Marrakech");
        assertThat(first.stars()).isEqualTo(4);
        assertThat(first.amenities()).containsExactly("wifi");
        assertThat(first.nightlyFromMad()).isEqualTo(new BigDecimal("200.00"));
    }

    @Test
    void capacityTimesRoomsMustCoverTheParty() {
        var riad = doc("Riad");
        UUID twin = id(1);
        query.hits = new SearchHits(List.of(riad), false);
        roomTypes.byHotel.put(riad.id(), List.of(cap(twin, 2)));
        availability.totals.put(twin, new BigDecimal("1200.00"));

        // 4 guests in 2 twins fit; 5 do not.
        assertThat(service.search(criteria(4, 2, null, null)).items()).hasSize(1);
        assertThat(service.search(criteria(5, 2, null, null)).items()).isEmpty();
    }

    @Test
    void nightlyIsTheTotalOverNightsTimesRoomsHalfUpToCents() {
        var riad = doc("Riad");
        UUID room = id(1);
        query.hits = new SearchHits(List.of(riad), false);
        roomTypes.byHotel.put(riad.id(), List.of(cap(room, 2)));
        availability.totals.put(room, new BigDecimal("1000.00")); // 3 nights x 2 rooms: 166.666...

        SearchResultItem item =
                service.search(criteria(2, 2, null, null)).items().getFirst();

        assertThat(item.nightlyFromMad()).isEqualTo(new BigDecimal("166.67"));
        assertThat(item.stayTotalMad()).isEqualTo(new BigDecimal("1000.00"));
    }

    @Test
    void priceBoundsAreExactAndInclusive() {
        var atMin = doc("AtMin");
        var below = doc("Below");
        var atMax = doc("AtMax");
        var above = doc("Above");
        query.hits = new SearchHits(List.of(below, atMin, atMax, above), false);
        price(below, id(1), "299.97"); // 99.99 a night
        price(atMin, id(2), "300.00"); // 100.00
        price(atMax, id(3), "600.00"); // 200.00
        price(above, id(4), "600.03"); // 200.01

        SearchResult result = service.search(criteria(1, 1, new BigDecimal("100"), new BigDecimal("200.00")));

        assertThat(result.items()).extracting(SearchResultItem::name).containsExactly("AtMin", "AtMax");
    }

    @Test
    void hotelsWithoutAFreeFittingRoomTypeAreDroppedButHasMoreStaysFromTheIndex() {
        var full = doc("Full");
        var free = doc("Free");
        var noRoomTypes = doc("Retired");
        query.hits = new SearchHits(List.of(full, free, noRoomTypes), true);
        roomTypes.byHotel.put(full.id(), List.of(cap(id(1), 2)));
        price(free, id(2), "300.00");

        SearchResult result = service.search(criteria(1, 1, null, null));

        assertThat(result.items()).extracting(SearchResultItem::name).containsExactly("Free");
        assertThat(result.hasMore()).isTrue();
        assertThat(result.page()).isZero();
        assertThat(result.size()).isEqualTo(20);
    }

    @Test
    void priceBoundsApplyPerRoomTypeBeforePickingTheCheapest() {
        var riad = doc("Riad");
        var allBelow = doc("AllBelow");
        UUID single = id(1);
        UUID suite = id(2);
        UUID palace = id(3);
        query.hits = new SearchHits(List.of(riad, allBelow), false);
        roomTypes.byHotel.put(riad.id(), List.of(cap(single, 2), cap(suite, 2), cap(palace, 2)));
        availability.totals.put(single, new BigDecimal("150.00")); // 50.00 a night: under minPrice
        availability.totals.put(suite, new BigDecimal("450.00")); // 150.00: in range
        availability.totals.put(palace, new BigDecimal("900.00")); // 300.00: over maxPrice
        price(allBelow, id(4), "150.00");

        SearchResult result = service.search(criteria(1, 1, new BigDecimal("100"), new BigDecimal("200")));

        assertThat(result.items()).singleElement().satisfies(item -> {
            assertThat(item.hotelId()).isEqualTo(riad.id());
            assertThat(item.roomTypeId()).isEqualTo(suite);
            assertThat(item.stayTotalMad()).isEqualTo(new BigDecimal("450.00"));
            assertThat(item.nightlyFromMad()).isEqualTo(new BigDecimal("150.00"));
        });
    }

    @Test
    void cheapestTieGoesToTheFirstRoomTypeInCatalogOrder() {
        var riad = doc("Riad");
        query.hits = new SearchHits(List.of(riad), false);
        roomTypes.byHotel.put(riad.id(), List.of(cap(id(1), 2), cap(id(2), 2)));
        availability.totals.put(id(2), new BigDecimal("500.00"));
        availability.totals.put(id(1), new BigDecimal("500.0"));

        assertThat(service.search(criteria(1, 1, null, null)).items().getFirst().roomTypeId())
                .isEqualTo(id(1));
    }

    @Test
    void emptyHitsAskNeitherCatalogNorInventory() {
        query.hits = new SearchHits(List.of(), false);

        SearchResult result = service.search(criteria(1, 1, null, null));

        assertThat(result.items()).isEmpty();
        assertThat(result.hasMore()).isFalse();
        assertThat(roomTypes.byHotelCalls).isEmpty();
        assertThat(availability.calls).isEmpty();
    }

    @Test
    void noFittingRoomTypeAnywhereSkipsInventory() {
        var riad = doc("Riad");
        query.hits = new SearchHits(List.of(riad), true);
        roomTypes.byHotel.put(riad.id(), List.of(cap(id(1), 1)));

        SearchResult result = service.search(criteria(3, 1, null, null));

        assertThat(result.items()).isEmpty();
        assertThat(result.hasMore()).isTrue();
        assertThat(availability.calls).isEmpty();
    }

    @Test
    void anUnavailableIndexFallsBackToPostgresDegraded() {
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        var riad = snapshot("Riad");
        var dar = snapshot("Dar");
        roomTypes.inCity = List.of(dar, riad); // name order, as catalog returns it
        roomTypes.byHotel.put(riad.id(), List.of(cap(id(1), 2)));
        roomTypes.byHotel.put(dar.id(), List.of(cap(id(2), 2)));
        availability.totals.put(id(1), new BigDecimal("300.00"));
        availability.totals.put(id(2), new BigDecimal("900.00"));

        SearchResult result = service.search(criteria(2, 1, null, null, Set.of(4, 5), Set.of("spa"), 0, 20));

        assertThat(result.degraded()).isTrue();
        assertThat(result.hasMore()).isFalse();
        // Postgres order (name), not price; amenities are not filtered (spa is missing from both).
        assertThat(result.items()).extracting(SearchResultItem::name).containsExactly("Dar", "Riad");
        assertThat(result.items().getFirst().amenities()).containsExactly("wifi");
        assertThat(result.items().getFirst().stayTotalMad()).isEqualTo(new BigDecimal("900.00"));
        assertThat(roomTypes.inCityCalls).containsExactly("Marrakech [4, 5] page=0 size=20");
    }

    @Test
    void degradedHasMoreProbesTheRowAfterAFullPage() {
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        roomTypes.inCity = List.of(snapshot("A"), snapshot("B"));
        roomTypes.probe = List.of(snapshot("C"));

        SearchResult result = service.search(criteria(1, 1, null, null, Set.of(), Set.of(), 3, 2));

        assertThat(result.degraded()).isTrue();
        assertThat(result.hasMore()).isTrue();
        // Page 3 of 2 is hotels 6 and 7; the one row at offset 8 (page 8 of size 1) says whether more follow.
        assertThat(roomTypes.inCityCalls).containsExactly("Marrakech [] page=3 size=2", "Marrakech [] page=8 size=1");
    }

    @Test
    void degradedFullPageWithNothingAfterItHasNoMore() {
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        roomTypes.inCity = List.of(snapshot("A"), snapshot("B"));

        assertThat(service.search(criteria(1, 1, null, null, Set.of(), Set.of(), 0, 2))
                        .hasMore())
                .isFalse();
    }

    @Test
    void degradedShortPageHasNoMoreAndNoProbe() {
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        roomTypes.inCity = List.of(snapshot("A"));

        SearchResult result = service.search(criteria(1, 1, null, null, Set.of(), Set.of(), 0, 2));

        assertThat(result.hasMore()).isFalse();
        assertThat(roomTypes.inCityCalls).hasSize(1);
    }

    @Test
    void anyOtherIndexFailurePropagatesWithoutFallback() {
        query.failure = new IllegalStateException("bug");

        assertThatThrownBy(() -> service.search(criteria(1, 1, null, null)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("bug");
        assertThat(roomTypes.inCityCalls).isEmpty();
    }

    @Test
    void latencyIsTimedAndTaggedWithDegradedAndOutcome() {
        query.hits = new SearchHits(List.of(), false);
        service.search(criteria(1, 1, null, null));
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        service.search(criteria(1, 1, null, null));
        service.search(criteria(1, 1, null, null));

        assertThat(latency("false", "success").count()).isEqualTo(1);
        assertThat(latency("true", "success").count()).isEqualTo(2);
        assertThat(latency("false", "error").count()).isZero();
        assertThat(latency("true", "error").count()).isZero();
    }

    @Test
    void failedSearchesAreTimedTooOnThePathTheyTook() {
        query.failure = new IllegalStateException("bug");
        assertThatThrownBy(() -> service.search(criteria(1, 1, null, null))).isInstanceOf(IllegalStateException.class);
        query.failure = new SearchUnavailableException("down", new RuntimeException());
        roomTypes.inCityFailure = new IllegalStateException("postgres down too");
        assertThatThrownBy(() -> service.search(criteria(1, 1, null, null))).isInstanceOf(IllegalStateException.class);

        assertThat(latency("false", "error").count()).isEqualTo(1);
        assertThat(latency("true", "error").count()).isEqualTo(1);
        assertThat(latency("false", "success").count()).isZero();
        assertThat(latency("true", "success").count()).isZero();
    }

    private Timer latency(String degraded, String outcome) {
        return meters.get("search.latency")
                .tag("degraded", degraded)
                .tag("outcome", outcome)
                .timer();
    }

    @Test
    void criteriaRefusesWhatTheSearchPathCannotServe() {
        assertThatThrownBy(() -> criteria(1, 1, null, null, Set.of(), Set.of(), 0, 0))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> criteria(1, 1, null, null, Set.of(), Set.of(), 0, 51))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> criteria(1, 1, null, null, Set.of(), Set.of(), -1, 20))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> criteria(1, 0, null, null)).isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> criteria(1, 10, null, null))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("rooms must be between 1 and 9");
        assertThat(criteria(1, 9, null, null).rooms()).isEqualTo(9);
        assertThatThrownBy(() -> criteria(31, 9, null, null))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("guests must be between 1 and 30");
        assertThat(criteria(30, 9, null, null).guests()).isEqualTo(30);
        assertThatThrownBy(() -> new SearchCriteria(
                        "Marrakech", CHECK_IN, CHECK_IN.plusDays(31), 1, 1, null, null, Set.of(), Set.of(), 0, 20))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("a stay is at most 30 nights");
        assertThat(new SearchCriteria(
                                "Marrakech",
                                CHECK_IN,
                                CHECK_IN.plusDays(30),
                                1,
                                1,
                                null,
                                null,
                                Set.of(),
                                Set.of(),
                                0,
                                20)
                        .checkOut())
                .isEqualTo(CHECK_IN.plusDays(30));
        assertThatThrownBy(() -> criteria(0, 1, null, null)).isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> new SearchCriteria(
                        "Marrakech", CHECK_IN, CHECK_IN, 1, 1, null, null, Set.of(), Set.of(), 0, 20))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(
                        () -> new SearchCriteria(" ", CHECK_IN, CHECK_OUT, 1, 1, null, null, Set.of(), Set.of(), 0, 20))
                .isInstanceOf(DomainValidationException.class);
        // 199 * 50 + 51 = 10001 hits would be read: past Elasticsearch's result window.
        assertThatThrownBy(() -> criteria(1, 1, null, null, Set.of(), Set.of(), 199, 50))
                .isInstanceOf(DomainValidationException.class);
        assertThat(criteria(1, 1, null, null, Set.of(), Set.of(), 198, 50).offset())
                .isEqualTo(9900);
    }

    private void price(HotelDocument hotel, UUID roomType, String total) {
        roomTypes.byHotel.put(hotel.id(), List.of(cap(roomType, 2)));
        availability.totals.put(roomType, new BigDecimal(total));
    }

    private static SearchCriteria criteria(
            int guests, int rooms, @Nullable BigDecimal minPrice, @Nullable BigDecimal maxPrice) {
        return criteria(guests, rooms, minPrice, maxPrice, Set.of(), Set.of(), 0, 20);
    }

    private static SearchCriteria criteria(
            int guests,
            int rooms,
            @Nullable BigDecimal minPrice,
            @Nullable BigDecimal maxPrice,
            Set<Integer> stars,
            Set<String> amenities,
            int page,
            int size) {
        return new SearchCriteria(
                "Marrakech", CHECK_IN, CHECK_OUT, guests, rooms, minPrice, maxPrice, stars, amenities, page, size);
    }

    private static HotelDocument doc(String name) {
        return new HotelDocument(
                UUID.randomUUID(),
                name,
                "Marrakech",
                null,
                null,
                4,
                List.of("wifi"),
                Map.of("2026-12", BigDecimal.TEN),
                Map.of("2026-12", BigDecimal.TEN));
    }

    private static HotelSnapshot snapshot(String name) {
        return new HotelSnapshot(UUID.randomUUID(), name, "Marrakech", null, null, 4, List.of("wifi"), true, List.of());
    }

    private static UUID id(int n) {
        return new UUID(0, n);
    }

    private static RoomTypeCapacity cap(UUID roomTypeId, int capacity) {
        return new RoomTypeCapacity(roomTypeId, capacity);
    }

    private static final class FakeQuery implements HotelSearchQuery {
        SearchHits hits = new SearchHits(List.of(), false);

        @Nullable
        RuntimeException failure;

        @Override
        public SearchHits search(SearchCriteria criteria) {
            if (failure != null) {
                throw failure;
            }
            return hits;
        }
    }

    private static final class FakeRoomTypes implements SearchableRoomTypes {
        final Map<UUID, List<RoomTypeCapacity>> byHotel = new HashMap<>();
        final List<List<UUID>> byHotelCalls = new ArrayList<>();
        List<HotelSnapshot> inCity = List.of();
        List<HotelSnapshot> probe = List.of();
        final List<String> inCityCalls = new ArrayList<>();

        @Nullable
        RuntimeException inCityFailure;

        @Override
        public Map<UUID, List<RoomTypeCapacity>> byHotel(Collection<UUID> hotelIds) {
            byHotelCalls.add(List.copyOf(hotelIds));
            var result = new HashMap<UUID, List<RoomTypeCapacity>>();
            hotelIds.forEach(id -> {
                if (byHotel.containsKey(id)) {
                    result.put(id, byHotel.get(id));
                }
            });
            return result;
        }

        @Override
        public List<HotelSnapshot> activeInCity(String city, Collection<Integer> stars, int page, int size) {
            inCityCalls.add(city + " " + stars.stream().sorted().toList() + " page=" + page + " size=" + size);
            if (inCityFailure != null) {
                throw inCityFailure;
            }
            return inCityCalls.size() == 1 ? inCity : probe;
        }
    }

    private static final class FakeAvailability implements StayAvailability {
        final Map<UUID, BigDecimal> totals = new HashMap<>();
        final List<List<UUID>> calls = new ArrayList<>();

        @Override
        public Map<UUID, BigDecimal> stayTotals(
                Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut, int rooms) {
            assertThat(checkIn).isEqualTo(CHECK_IN);
            assertThat(checkOut).isEqualTo(CHECK_OUT);
            calls.add(List.copyOf(roomTypeIds));
            var result = new HashMap<UUID, BigDecimal>();
            roomTypeIds.forEach(id -> {
                if (totals.containsKey(id)) {
                    result.put(id, totals.get(id));
                }
            });
            return result;
        }
    }
}
