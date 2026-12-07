package ma.nuzul.reservation.application;

/** In-port: a guest lists their own reservations, one page of one scope at a time ("My reservations"). */
public interface ListReservationsUseCase {

    int MAX_SIZE = 50;

    /**
     * Only the guest's reservations, as stored (statuses are not recomputed), with catalog's names.
     *
     * @param page zero-based, at least 0
     * @param size 1 to {@value #MAX_SIZE}
     * @throws ma.nuzul.shared.error.DomainValidationException VALIDATION_FAILED (400) for a missing guest or scope, or
     *     a page or size out of range
     */
    ReservationListPage list(String guestSub, ReservationScope scope, int page, int size);
}
