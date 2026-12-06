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
 * Story 4.3: every night of a stay with its rate and free rooms, through the one full-join SQL on real Postgres. Rows
 * are inserted directly on fresh room types (no cleanup), on nights inside the premade partitions.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class StayNightsIT {

    @Autowired
    StayNights stayNights;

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

    @Test
    void eachNightCarriesItsRateAndFreeRoomsWhicheverSideIsMissing() {
        UUID id = roomType();
        fixtures().inventory(id, night(0), 5, 2);
        fixtures().rate(id, night(0), "450.50");
        fixtures().rate(id, night(1), "300.25"); // a rate, no inventory row
        fixtures().inventory(id, night(2), 4, 4); // inventory, sold out, no rate
        // night(3) has neither; night(4) is past checkOut and must not show.
        fixtures().inventory(id, night(4), 9, 0);
        fixtures().rate(id, night(4), "1.00");
        // The night before checkIn must not show either.
        fixtures().inventory(id, night(-1), 9, 0);

        Map<UUID, List<StayNight>> nights = stayNights.byNight(List.of(id), night(0), night(4));

        assertThat(nights.get(id))
                .containsExactly(
                        new StayNight(night(0), new BigDecimal("450.50"), 3),
                        new StayNight(night(1), new BigDecimal("300.25"), null),
                        new StayNight(night(2), null, 0),
                        new StayNight(night(3), null, null));
        assertThat(nights.get(id).getFirst().priceMad().scale()).isEqualTo(2);
    }

    @Test
    void roomTypesStayApartAndAnUnknownOneHasEveryNightEmpty() {
        UUID a = roomType();
        UUID b = roomType();
        UUID unknown = UUID.randomUUID();
        fixtures().inventory(a, night(0), 1, 0);
        fixtures().rate(a, night(0), "100.00");
        fixtures().inventory(b, night(0), 2, 0);
        fixtures().rate(b, night(0), "200.00");

        Map<UUID, List<StayNight>> nights = stayNights.byNight(List.of(a, b, unknown), night(0), night(1));

        assertThat(nights.get(a)).containsExactly(new StayNight(night(0), new BigDecimal("100.00"), 1));
        assertThat(nights.get(b)).containsExactly(new StayNight(night(0), new BigDecimal("200.00"), 2));
        assertThat(nights.get(unknown)).containsExactly(new StayNight(night(0), null, null));
    }

    @Test
    void aStayIsAvailableByItsNightsExactlyWhenStayAvailabilityPricesIt() {
        UUID free = roomType();
        UUID tight = roomType();
        for (int i = 0; i < 3; i++) {
            fixtures().inventory(free, night(i), 5, 0);
            fixtures()
                    .rate(free, night(i), List.of("450.50", "300.25", "199.99").get(i));
            fixtures().inventory(tight, night(i), 3, i == 1 ? 2 : 0); // one room left on the middle night
            fixtures().rate(tight, night(i), "100.00");
        }

        for (int rooms = 1; rooms <= 2; rooms++) {
            Map<UUID, BigDecimal> totals = availability.stayTotals(List.of(free, tight), night(0), night(3), rooms);
            Map<UUID, List<StayNight>> nights = stayNights.byNight(List.of(free, tight), night(0), night(3));
            for (UUID id : List.of(free, tight)) {
                BigDecimal fromNights = totalOf(nights.get(id), rooms);
                if (fromNights == null) {
                    assertThat(totals).doesNotContainKey(id);
                } else {
                    assertThat(totals.get(id)).isEqualTo(fromNights);
                }
            }
        }
        assertThat(availability.stayTotals(List.of(tight), night(0), night(3), 2))
                .isEmpty();
    }

    /** The hotel page's rule, restated: every night priced and with {@code rooms} free, sum times rooms. */
    private static BigDecimal totalOf(List<StayNight> nights, int rooms) {
        BigDecimal sum = BigDecimal.ZERO;
        for (StayNight n : nights) {
            if (n.priceMad() == null || n.free() == null || n.free() < rooms) {
                return null;
            }
            sum = sum.add(n.priceMad());
        }
        return sum.multiply(BigDecimal.valueOf(rooms));
    }
}
