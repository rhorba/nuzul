package ma.nuzul.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.inventory.StayNight;
import ma.nuzul.shared.error.DomainValidationException;
import org.junit.jupiter.api.Test;

/** The validation, short-circuit and night filling of StayNights; the full-join SQL is proven by StayNightsIT. */
class StayNightsServiceTest {

    private static final LocalDate IN = LocalDate.of(2027, 1, 15);

    private final UUID stocked = UUID.randomUUID();
    private final UUID unknown = UUID.randomUUID();
    private final List<StayNightsPort.RoomTypeNight> rows = new ArrayList<>();
    private int calls;

    private final StayNightsPort port = (ids, checkIn, checkOut) -> {
        calls++;
        return rows;
    };

    private final StayNightsService service = new StayNightsService(port);

    @Test
    void everyRoomTypeGetsOneEntryPerNightInOrderWithMissingNightsNull() {
        // Rows come back in no particular order; night 1 has neither a rate nor inventory.
        rows.add(row(stocked, 2, null, 4));
        rows.add(row(stocked, 0, "450.50", 3));

        Map<UUID, List<StayNight>> nights = service.byNight(List.of(stocked, unknown), IN, IN.plusDays(3));

        assertThat(calls).isOne();
        assertThat(nights).containsOnlyKeys(stocked, unknown);
        assertThat(nights.get(stocked))
                .containsExactly(
                        new StayNight(IN, new BigDecimal("450.50"), 3),
                        new StayNight(IN.plusDays(1), null, null),
                        new StayNight(IN.plusDays(2), null, 4));
        assertThat(nights.get(unknown))
                .containsExactly(
                        new StayNight(IN, null, null),
                        new StayNight(IN.plusDays(1), null, null),
                        new StayNight(IN.plusDays(2), null, null));
    }

    @Test
    void noRoomTypesQueriesNothingButTheStayIsStillValidated() {
        assertThat(service.byNight(List.of(), IN, IN.plusDays(1))).isEmpty();
        assertThat(service.byNight(null, IN, IN.plusDays(1))).isEmpty();
        assertThat(calls).isZero();
        assertThatThrownBy(() -> service.byNight(List.of(), IN, IN))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("checkOut must be after checkIn");
        assertThatThrownBy(() -> service.byNight(List.of(stocked), IN, IN.plusDays(31)))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("a stay is at most 30 nights");
        assertThat(calls).isZero();
    }

    private static StayNightsPort.RoomTypeNight row(UUID roomTypeId, int night, String price, Integer free) {
        return new StayNightsPort.RoomTypeNight(
                roomTypeId, new StayNight(IN.plusDays(night), price == null ? null : new BigDecimal(price), free));
    }
}
