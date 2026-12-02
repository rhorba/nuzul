package ma.nuzul.search.adapter.in.web;

import java.time.Clock;
import java.time.LocalDate;
import ma.nuzul.inventory.StayAvailability;
import ma.nuzul.shared.error.DomainValidationException;

/** The check-in rule public reads share (search, the hotel page): today or later, inside the booking window. */
final class CheckInDate {

    private CheckInDate() {}

    /**
     * Refuses a {@code checkIn} before today (in the application time zone, from {@code clock}) or on or after
     * today + {@value StayAvailability#BOOKING_WINDOW_DAYS} days.
     *
     * @throws DomainValidationException VALIDATION_FAILED
     */
    static void requireBookable(LocalDate checkIn, Clock clock) {
        LocalDate today = LocalDate.now(clock);
        if (checkIn.isBefore(today)) {
            throw new DomainValidationException("checkIn must not be in the past");
        }
        if (!checkIn.isBefore(today.plusDays(StayAvailability.BOOKING_WINDOW_DAYS))) {
            throw new DomainValidationException(
                    "checkIn must be within " + StayAvailability.BOOKING_WINDOW_DAYS + " days");
        }
    }
}
