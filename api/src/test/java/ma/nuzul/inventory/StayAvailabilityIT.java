package ma.nuzul.inventory;

import static ma.nuzul.inventory.ReserveFixtures.night;
import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Story 3.3: which room types can take a stay, and its exact total, through the one grouped SQL on real Postgres.
 * Rows are inserted directly on fresh room types (no cleanup); nights come from {@link ReserveFixtures#night} so they
 * fall inside the premade room_inventory partitions.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class StayAvailabilityIT {

    @Autowired
    StayAvailability availability;

    @Autowired
    JdbcTemplate jdbc;

    private ReserveFixtures fixtures() {
        return new ReserveFixtures(jdbc);
    }

    private UUID roomType() {
        return fixtures().roomType("owner-" + UUID.randomUUID());
    }

    /** Inventory (total, reserved) and a rate on each night of [night(0), night(3)). */
    private UUID roomTypeOnThreeNights(int total, int reserved, String... prices) {
        UUID id = roomType();
        for (int i = 0; i < 3; i++) {
            fixtures().inventory(id, night(i), total, reserved);
            fixtures().rate(id, night(i), prices[i]);
        }
        return id;
    }

    @Test
    void theTotalIsTheSumOfTheNightlyRatesTimesTheRoomsExactly() {
        UUID id = roomTypeOnThreeNights(5, 0, "450.50", "300.25", "199.99");

        Map<UUID, BigDecimal> totals = availability.stayTotals(List.of(id), night(0), night(3), 2);

        // (450.50 + 300.25 + 199.99) * 2 = 950.74 * 2
        assertThat(totals).containsOnlyKeys(id);
        assertThat(totals.get(id)).isEqualByComparingTo("1901.48");
        assertThat(totals.get(id).scale()).isEqualTo(2);
    }

    @Test
    void aNightWithFewerFreeRoomsThanAskedExcludesTheRoomType() {
        UUID id = roomTypeOnThreeNights(5, 0, "100.00", "100.00", "100.00");
        jdbc.update(
                "UPDATE room_inventory SET reserved = 4 WHERE room_type_id = ? AND night = ?", id, night(1)); // 1 free

        assertThat(availability.stayTotals(List.of(id), night(0), night(3), 2)).isEmpty();
        assertThat(availability.stayTotals(List.of(id), night(0), night(3), 1))
                .containsOnlyKeys(id)
                .hasEntrySatisfying(id, t -> assertThat(t).isEqualByComparingTo("300.00"));
    }

    @Test
    void aNightWithoutARateExcludesTheRoomType() {
        UUID id = roomType();
        for (int i = 0; i < 3; i++) {
            fixtures().inventory(id, night(i), 5, 0);
        }
        fixtures().rate(id, night(0), "100.00");
        fixtures().rate(id, night(2), "100.00"); // night(1) unpriced

        assertThat(availability.stayTotals(List.of(id), night(0), night(3), 1)).isEmpty();
    }

    @Test
    void aNightWithoutAnInventoryRowExcludesTheRoomType() {
        UUID id = roomType();
        for (int i = 0; i < 3; i++) {
            fixtures().rate(id, night(i), "100.00");
        }
        fixtures().inventory(id, night(0), 5, 0);
        fixtures().inventory(id, night(2), 5, 0); // night(1) has no inventory row

        assertThat(availability.stayTotals(List.of(id), night(0), night(3), 1)).isEmpty();
    }

    @Test
    void theCheckOutNightIsNotStayedSoItNeedsNoInventoryOrRate() {
        UUID id = roomTypeOnThreeNights(1, 0, "100.00", "200.00", "300.00");
        // night(3) (the checkout day of a stay ending there) has nothing; night(-1) before checkIn is irrelevant too.

        assertThat(availability.stayTotals(List.of(id), night(0), night(3), 1))
                .hasEntrySatisfying(id, t -> assertThat(t).isEqualByComparingTo("600.00"));
        assertThat(availability.stayTotals(List.of(id), night(1), night(3), 1))
                .hasEntrySatisfying(id, t -> assertThat(t).isEqualByComparingTo("500.00"));
    }

    @Test
    void severalRoomTypesInOneCallAreJudgedIndependently() {
        UUID cheap = roomTypeOnThreeNights(3, 0, "100.00", "100.00", "100.00");
        UUID dear = roomTypeOnThreeNights(3, 1, "450.50", "450.50", "450.50");
        UUID full = roomTypeOnThreeNights(3, 3, "1.00", "1.00", "1.00");
        UUID unknown = UUID.randomUUID();

        Map<UUID, BigDecimal> totals =
                availability.stayTotals(List.of(cheap, dear, full, unknown), night(0), night(3), 2);

        assertThat(totals).containsOnlyKeys(cheap, dear);
        assertThat(totals.get(cheap)).isEqualByComparingTo("600.00");
        assertThat(totals.get(dear)).isEqualByComparingTo("2703.00");
    }

    @Test
    void noRoomTypesGiveAnEmptyMap() {
        assertThat(availability.stayTotals(List.of(), night(0), night(3), 1)).isEmpty();
    }
}
