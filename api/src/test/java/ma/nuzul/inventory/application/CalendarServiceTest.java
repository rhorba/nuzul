package ma.nuzul.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.RoomTypeOwnership;
import ma.nuzul.inventory.domain.BookingWindow;
import ma.nuzul.inventory.domain.CalendarNight;
import ma.nuzul.shared.error.CodedException;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import org.junit.jupiter.api.Test;

/** Story 5.2: the admin calendar read, against an in-memory port and a fixed clock; no Spring. */
class CalendarServiceTest {

    /* Same fixed offset trick as InventoryAdminServiceTest: 23:30 UTC on Nov 18 is Nov 19 at UTC+1. */
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-11-18T23:30:00Z"), ZoneOffset.ofHours(1));
    private static final LocalDate TODAY = LocalDate.of(2026, 11, 19);
    private static final String OWNER = "owner-1";

    private final UUID roomTypeId = UUID.randomUUID();
    private final InMemoryCalendarQuery query = new InMemoryCalendarQuery();
    private final RoomTypeOwnership ownership =
            (id, sub) -> id.equals(roomTypeId) && sub.equals(OWNER) ? Optional.of(UUID.randomUUID()) : Optional.empty();
    private final CalendarService service = new CalendarService(query, ownership, CLOCK);

    private static LocalDate day(int plusDays) {
        return TODAY.plusDays(plusDays);
    }

    private static CodedException thrown(Runnable call) {
        Throwable t = catchThrowable(call::run);
        assertThat(t).isInstanceOf(CodedException.class);
        return (CodedException) t;
    }

    @Test
    void returnsEveryNightOfTheHalfOpenRangeAscendingWithNullsForMissingRows() {
        query.stock(roomTypeId, day(1), 5, 2);
        query.price(roomTypeId, day(1), "450.50", true);
        query.stock(roomTypeId, day(2), 3, 0);
        query.price(roomTypeId, day(3), "600.00", false);

        List<CalendarNight> nights = service.calendar(OWNER, roomTypeId, day(1), day(5));

        assertThat(nights)
                .containsExactly(
                        new CalendarNight(day(1), 5, 2, new BigDecimal("450.50"), true),
                        new CalendarNight(day(2), 3, 0, null, null),
                        new CalendarNight(day(3), null, 0, new BigDecimal("600.00"), false),
                        new CalendarNight(day(4), null, 0, null, null));
    }

    @Test
    void wholeWindowOf180NightsIsAccepted() {
        assertThat(service.calendar(OWNER, roomTypeId, TODAY, day(BookingWindow.DAYS)))
                .hasSize(BookingWindow.DAYS);
    }

    @Test
    void missingBoundsAreValidationFailed() {
        assertValidationFailed(null, day(2));
        assertValidationFailed(day(1), null);
    }

    @Test
    void toNotAfterFromIsValidationFailed() {
        assertValidationFailed(day(3), day(3));
        assertValidationFailed(day(3), day(2));
    }

    @Test
    void moreThan180NightsIsValidationFailed() {
        assertValidationFailed(TODAY, day(BookingWindow.DAYS + 1));
    }

    @Test
    void shapeIsCheckedBeforeOwnership() {
        var e = thrown(() -> service.calendar("intruder", roomTypeId, day(3), day(2)));

        assertThat(e.code()).isEqualTo(DomainValidationException.VALIDATION_FAILED);
    }

    @Test
    void otherOwnerIsRoomTypeNotFound() {
        var e = thrown(() -> service.calendar("intruder", roomTypeId, day(0), day(1)));

        assertThat(e).isInstanceOf(NotFoundException.class);
        assertThat(e.code()).isEqualTo(CalendarService.ROOM_TYPE_NOT_FOUND);
        assertThat(query.calls).isZero();
    }

    @Test
    void unknownRoomTypeIsRoomTypeNotFound() {
        var e = thrown(() -> service.calendar(OWNER, UUID.randomUUID(), day(0), day(1)));

        assertThat(e.code()).isEqualTo(CalendarService.ROOM_TYPE_NOT_FOUND);
    }

    @Test
    void ownershipIsCheckedBeforeTheWindow() {
        var e = thrown(() -> service.calendar("intruder", roomTypeId, day(-1), day(1)));

        assertThat(e.code()).isEqualTo(CalendarService.ROOM_TYPE_NOT_FOUND);
    }

    @Test
    void fromBeforeTodayIsOutsideTheWindow() {
        var e = thrown(() -> service.calendar(OWNER, roomTypeId, day(-1), day(2)));

        assertThat(e).isInstanceOf(DomainValidationException.class);
        assertThat(e.code()).isEqualTo(BookingWindow.NIGHT_OUTSIDE_WINDOW);
        assertThat(e.properties()).containsEntry("nights", List.of(day(-1).toString()));
        assertThat(query.calls).isZero();
    }

    @Test
    void toAfterTheWindowEndIsOutsideTheWindow() {
        var e = thrown(() -> service.calendar(OWNER, roomTypeId, day(10), day(BookingWindow.DAYS + 1)));

        assertThat(e.code()).isEqualTo(BookingWindow.NIGHT_OUTSIDE_WINDOW);
        assertThat(e.properties())
                .containsEntry("nights", List.of(day(BookingWindow.DAYS).toString()));
        assertThat(query.calls).isZero();
    }

    @Test
    void singleNightOutsideTheWindowIsListedOnce() {
        var e = thrown(() -> service.calendar(OWNER, roomTypeId, day(-1), day(0)));

        assertThat(e.properties()).containsEntry("nights", List.of(day(-1).toString()));
    }

    @Test
    void windowEdgesAreAccepted() {
        assertThat(service.calendar(OWNER, roomTypeId, TODAY, day(1))).hasSize(1);
        assertThat(service.calendar(OWNER, roomTypeId, day(BookingWindow.DAYS - 1), day(BookingWindow.DAYS)))
                .hasSize(1);
    }

    private void assertValidationFailed(LocalDate from, LocalDate to) {
        var e = thrown(() -> service.calendar(OWNER, roomTypeId, from, to));

        assertThat(e).isInstanceOf(DomainValidationException.class);
        assertThat(e.code()).isEqualTo(DomainValidationException.VALIDATION_FAILED);
        assertThat(query.calls).isZero();
    }
}
