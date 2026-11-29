package ma.nuzul.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Story 3.3: the catalog reads behind public search (room-type capacities per hotel and the degraded-search page by
 * city), against real Postgres. Each test uses its own random city, so other tests' hotels never share its pages.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class SearchableRoomTypesIT {

    @Autowired
    SearchableRoomTypes searchable;

    @Autowired
    JdbcTemplate jdbc;

    private final String owner = "owner-" + UUID.randomUUID();
    private final String city = "City-" + UUID.randomUUID();

    private UUID hotel(String name, String city, @Nullable Integer stars, String status) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO hotel (id, owner_sub, name, city, stars, status) VALUES (?, ?, ?, ?, ?, ?)",
                id,
                owner,
                name,
                city,
                stars,
                status);
        return id;
    }

    private UUID roomType(UUID hotelId, int capacity) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO room_type (id, hotel_id, name, capacity) VALUES (?, ?, 'Room', ?)", id, hotelId, capacity);
        return id;
    }

    private List<UUID> idsInPostgresOrder(UUID hotelId) {
        return jdbc.queryForList("SELECT id FROM room_type WHERE hotel_id = ? ORDER BY id", UUID.class, hotelId);
    }

    @Test
    void byHotelGivesEachActiveHotelsCapacitiesAscendingByRoomTypeId() {
        UUID a = hotel("A", city, 3, "ACTIVE");
        UUID b = hotel("B", city, 4, "ACTIVE");
        UUID retired = hotel("R", city, 4, "INACTIVE");
        UUID empty = hotel("E", city, 4, "ACTIVE");
        UUID a1 = roomType(a, 2);
        UUID a2 = roomType(a, 4);
        UUID b1 = roomType(b, 1);
        roomType(retired, 2);

        Map<UUID, List<RoomTypeCapacity>> byHotel =
                searchable.byHotel(List.of(a, b, retired, empty, UUID.randomUUID()));

        assertThat(byHotel).containsOnlyKeys(a, b);
        assertThat(byHotel.get(a)).containsExactlyInAnyOrder(new RoomTypeCapacity(a1, 2), new RoomTypeCapacity(a2, 4));
        assertThat(byHotel.get(a))
                .extracting(RoomTypeCapacity::roomTypeId)
                .containsExactlyElementsOf(idsInPostgresOrder(a));
        assertThat(byHotel.get(b)).containsExactly(new RoomTypeCapacity(b1, 1));
    }

    @Test
    void byHotelOfNothingIsEmpty() {
        assertThat(searchable.byHotel(List.of())).isEmpty();
        assertThat(searchable.byHotel(null)).isEmpty();
    }

    @Test
    void activeInCityListsActiveHotelsOfThatCityByNameThenId() {
        UUID zeta = hotel("Zeta", city, 5, "ACTIVE");
        UUID alpha = hotel("Alpha", city, 3, "ACTIVE");
        UUID twin1 = hotel("Mid", city, null, "ACTIVE");
        UUID twin2 = hotel("Mid", city, 4, "ACTIVE");
        hotel("Aaa retired", city, 3, "INACTIVE");
        hotel("Aaa elsewhere", "Other-" + UUID.randomUUID(), 3, "ACTIVE");
        hotel("Aaa other case", city.toUpperCase(), 3, "ACTIVE"); // exact match, like the keyword field in the index
        UUID rt = roomType(alpha, 2);

        List<HotelSnapshot> page = searchable.activeInCity(city, List.of(), 0, 10);

        List<UUID> twins =
                jdbc.queryForList("SELECT id FROM hotel WHERE id IN (?, ?) ORDER BY id", UUID.class, twin1, twin2);
        assertThat(page).extracting(HotelSnapshot::id).containsExactly(alpha, twins.get(0), twins.get(1), zeta);
        assertThat(page).allSatisfy(s -> {
            assertThat(s.active()).isTrue();
            assertThat(s.city()).isEqualTo(city);
        });
        assertThat(page.get(0).roomTypeIds()).containsExactly(rt);
        assertThat(page.get(3).roomTypeIds()).isEmpty();
    }

    @Test
    void activeInCityPagesDeterministically() {
        UUID c = hotel("C", city, 3, "ACTIVE");
        UUID a = hotel("A", city, 3, "ACTIVE");
        UUID d = hotel("D", city, 3, "ACTIVE");
        UUID b = hotel("B", city, 3, "ACTIVE");
        UUID e = hotel("E", city, 3, "ACTIVE");

        assertThat(searchable.activeInCity(city, List.of(), 0, 2))
                .extracting(HotelSnapshot::id)
                .containsExactly(a, b);
        assertThat(searchable.activeInCity(city, List.of(), 1, 2))
                .extracting(HotelSnapshot::id)
                .containsExactly(c, d);
        assertThat(searchable.activeInCity(city, List.of(), 2, 2))
                .extracting(HotelSnapshot::id)
                .containsExactly(e);
        assertThat(searchable.activeInCity(city, List.of(), 3, 2)).isEmpty();
    }

    @Test
    void activeInCityFiltersOnTheGivenStars() {
        UUID three = hotel("Three", city, 3, "ACTIVE");
        UUID four = hotel("Four", city, 4, "ACTIVE");
        UUID five = hotel("Five", city, 5, "ACTIVE");
        hotel("Unrated", city, null, "ACTIVE");

        assertThat(searchable.activeInCity(city, List.of(4, 5), 0, 10))
                .extracting(HotelSnapshot::id)
                .containsExactly(five, four);
        assertThat(searchable.activeInCity(city, List.of(3), 0, 10))
                .extracting(HotelSnapshot::id)
                .containsExactly(three);
    }

    @Test
    void activeInCityRefusesABadPageOrSize() {
        assertThatThrownBy(() -> searchable.activeInCity(city, List.of(), -1, 10))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> searchable.activeInCity(city, List.of(), 0, 0))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> searchable.activeInCity(city, List.of(), 0, 101))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(searchable.activeInCity(city, List.of(), 0, 100)).isEmpty();
    }
}
