package ma.nuzul.reservation.application;

import java.util.UUID;

/** In-port: a guest reads one of their reservations (the hold or confirmation screen, the reservation detail). */
public interface ViewReservationUseCase {

    /**
     * The reservation as stored: a HELD row past its hold expiry is returned HELD (no new expiry semantics).
     *
     * @throws ma.nuzul.shared.error.NotFoundException RESERVATION_NOT_FOUND (404), also for another guest's reservation
     */
    ReservationDetail view(String guestSub, UUID reservationId);
}
