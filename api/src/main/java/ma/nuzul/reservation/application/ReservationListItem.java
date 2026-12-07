package ma.nuzul.reservation.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailHotel;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailRoomType;
import ma.nuzul.reservation.domain.ReservationStatus;

/**
 * A reservation in the guest's list: the {@link ReservationDetail} fields a row shows, without the cancellation policy
 * (the detail has it). Same names and meaning; {@code hotel} and {@code roomType} are the detail's own records.
 *
 * @param status as stored: a HELD reservation past {@code holdExpiresAt} reads HELD until the expiry job moves it
 * @param totalMad frozen at hold time, the exact NUMERIC value (scale kept)
 * @param checkOut exclusive: the stay is the nights from {@code checkIn} up to, not including, this date
 */
public record ReservationListItem(
        UUID id,
        ReservationStatus status,
        LocalDate checkIn,
        LocalDate checkOut,
        int rooms,
        BigDecimal totalMad,
        Instant holdExpiresAt,
        ReservationDetailHotel hotel,
        ReservationDetailRoomType roomType) {}
