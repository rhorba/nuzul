package ma.nuzul.reservation.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import ma.nuzul.reservation.domain.ReservationStatus;
import org.jspecify.annotations.Nullable;

/**
 * A guest's reservation as stored (story 4.4), with the room type and hotel names catalog has now. Nothing is
 * recomputed: {@code status} is the stored one, so a HELD reservation past {@code holdExpiresAt} reads HELD until the
 * expiry job moves it (clients compare {@code holdExpiresAt} with the time themselves).
 *
 * @param holdExpiresAt when the hold ends or ended; kept after a confirm, cancel or expiry. Never null: every
 *     reservation starts as a hold, which sets it (the column allows NULL, but the only insert path, the hold, always writes it)
 * @param totalMad frozen at hold time, the exact NUMERIC value (scale kept), as in the hold response
 * @param checkOut exclusive: the stay is the nights from {@code checkIn} up to, not including, this date
 * @param cancellation the policy frozen at hold time
 */
public record ReservationDetail(
        UUID id,
        ReservationStatus status,
        Instant holdExpiresAt,
        BigDecimal totalMad,
        LocalDate checkIn,
        LocalDate checkOut,
        int rooms,
        ReservationDetailCancellation cancellation,
        ReservationDetailRoomType roomType,
        ReservationDetailHotel hotel) {

    /**
     * @param refundable cancelling can be free (full refund)
     * @param freeUntil cancelling before this instant is free; null when the stay is not refundable
     */
    public record ReservationDetailCancellation(
            boolean refundable, @Nullable Instant freeUntil) {}

    public record ReservationDetailRoomType(UUID id, String name) {}

    public record ReservationDetailHotel(UUID id, String name, String city) {}
}
