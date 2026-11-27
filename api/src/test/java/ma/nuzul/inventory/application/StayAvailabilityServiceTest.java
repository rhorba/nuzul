package ma.nuzul.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.shared.error.DomainValidationException;
import org.junit.jupiter.api.Test;

/** The validation and short-circuits of StayAvailability; the grouped SQL is proven by StayAvailabilityIT. */
class StayAvailabilityServiceTest {

    private static final LocalDate IN = LocalDate.of(2027, 1, 15);

    private final UUID roomTypeId = UUID.randomUUID();
    private int calls;
    private int askedNights;
    private int askedRooms;

    private final StayAvailabilityPort port = (ids, checkIn, checkOut, nights, rooms) -> {
        calls++;
        askedNights = nights;
        askedRooms = rooms;
        return Map.of(roomTypeId, new BigDecimal("100.00"));
    };

    private final StayAvailabilityService service = new StayAvailabilityService(port);

    @Test
    void passesTheNightCountAndRoomsToOneQuery() {
        assertThat(service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(3), 2))
                .containsOnlyKeys(roomTypeId);
        assertThat(calls).isOne();
        assertThat(askedNights).isEqualTo(3);
        assertThat(askedRooms).isEqualTo(2);
    }

    @Test
    void emptyOrNullRoomTypesAnswerEmptyWithoutQuerying() {
        assertThat(service.stayTotals(List.of(), IN, IN.plusDays(1), 1)).isEmpty();
        assertThat(service.stayTotals(null, IN, IN.plusDays(1), 1)).isEmpty();
        assertThat(calls).isZero();
    }

    @Test
    void checkOutMustBeAfterCheckIn() {
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), IN, IN, 1))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), IN, IN.minusDays(1), 1))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), null, IN, 1))
                .isInstanceOf(DomainValidationException.class);
        assertThat(calls).isZero();
    }

    @Test
    void aStayIsOneToThirtyNights() {
        assertThat(service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(30), 1))
                .isNotEmpty();
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(31), 1))
                .isInstanceOf(DomainValidationException.class);
    }

    @Test
    void roomsAreOneToNine() {
        assertThat(service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(1), 9))
                .isNotEmpty();
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(1), 0))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> service.stayTotals(List.of(roomTypeId), IN, IN.plusDays(1), 10))
                .isInstanceOf(DomainValidationException.class);
    }

    @Test
    void anInvalidStayIsRefusedEvenWithNoRoomTypes() {
        assertThatThrownBy(() -> service.stayTotals(List.of(), IN, IN, 1))
                .isInstanceOf(DomainValidationException.class);
    }
}
