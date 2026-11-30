package ma.nuzul.reservation;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

/**
 * A reservation as the notifier reads it: the stay, its current status and the guest to write to. Read-only and
 * detached. {@link #toString()} masks the guest's name and email, so logging the record never leaks them.
 *
 * @param checkOut exclusive (half-open stay: the last night is the one before)
 * @param status the reservation's current status name (HELD, CONFIRMED, CANCELLED or EXPIRED)
 * @param totalMad the frozen total in MAD, exact (NUMERIC)
 */
public record ReservationContact(
        UUID reservationId,
        UUID hotelId,
        UUID roomTypeId,
        String guestName,
        String guestEmail,
        LocalDate checkIn,
        LocalDate checkOut,
        int rooms,
        String status,
        BigDecimal totalMad) {

    @Override
    public String toString() {
        return "ReservationContact[reservationId=" + reservationId
                + ", hotelId=" + hotelId
                + ", roomTypeId=" + roomTypeId
                + ", guestName=***, guestEmail=***"
                + ", checkIn=" + checkIn
                + ", checkOut=" + checkOut
                + ", rooms=" + rooms
                + ", status=" + status
                + ", totalMad=" + totalMad + "]";
    }
}
