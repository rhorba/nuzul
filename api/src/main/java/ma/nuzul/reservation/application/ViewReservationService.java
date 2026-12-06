package ma.nuzul.reservation.application;

import java.util.UUID;
import ma.nuzul.catalog.RoomTypeLabel;
import ma.nuzul.catalog.RoomTypeLabels;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailCancellation;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailHotel;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailRoomType;
import ma.nuzul.reservation.domain.Reservation;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Two reads in one read-only transaction: the reservation, scoped to the guest in SQL (another guest's id reads as
 * unknown, never 403), then its room type and hotel names from catalog's {@link RoomTypeLabels}, whatever the hotel's
 * status. No cache.
 */
@Service
class ViewReservationService implements ViewReservationUseCase {

    private final ReservationRepositoryPort reservations;
    private final RoomTypeLabels labels;

    ViewReservationService(ReservationRepositoryPort reservations, RoomTypeLabels labels) {
        this.reservations = reservations;
        this.labels = labels;
    }

    @Override
    @Transactional(readOnly = true)
    public ReservationDetail view(String guestSub, UUID reservationId) {
        if (guestSub == null || reservationId == null) {
            throw new DomainValidationException("reservation id is required");
        }
        Reservation r = reservations
                .findForGuest(reservationId, guestSub)
                .orElseThrow(() -> new NotFoundException(
                        CancelService.RESERVATION_NOT_FOUND, "Reservation " + reservationId + " not found"));
        // room_type_id is a foreign key and catalog never deletes room types: a miss is a broken invariant, not a 404.
        RoomTypeLabel label = labels.find(r.roomTypeId())
                .orElseThrow(() -> new IllegalStateException(
                        "Room type " + r.roomTypeId() + " of reservation " + r.id() + " not found in catalog"));
        return new ReservationDetail(
                r.id(),
                r.status(),
                r.holdExpiresAt(),
                r.totalMad(),
                r.checkIn(),
                r.checkOut(),
                r.rooms(),
                new ReservationDetailCancellation(
                        r.cancellationPolicy().refundable(),
                        r.cancellationPolicy().freeUntil()),
                new ReservationDetailRoomType(label.roomTypeId(), label.roomTypeName()),
                new ReservationDetailHotel(label.hotelId(), label.hotelName(), label.hotelCity()));
    }
}
