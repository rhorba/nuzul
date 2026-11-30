package ma.nuzul.notification.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

/**
 * What a guest email says, before it is rendered. {@link #toString()} masks the guest's name.
 *
 * @param checkOut exclusive (the last night is the one before)
 * @param totalMad exact; the renderer rounds it to 2 decimals
 */
public record EmailContent(
        UUID reservationId,
        String guestName,
        String hotelName,
        String city,
        LocalDate checkIn,
        LocalDate checkOut,
        long nights,
        int rooms,
        BigDecimal totalMad) {

    @Override
    public String toString() {
        return "EmailContent[reservationId=" + reservationId
                + ", guestName=***"
                + ", hotelName=" + hotelName
                + ", city=" + city
                + ", checkIn=" + checkIn
                + ", checkOut=" + checkOut
                + ", nights=" + nights
                + ", rooms=" + rooms
                + ", totalMad=" + totalMad + "]";
    }
}
