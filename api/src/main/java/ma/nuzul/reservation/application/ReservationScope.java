package ma.nuzul.reservation.application;

/**
 * Which of a guest's reservations a list shows (story 4.5). The split is by "now" and "today" from the shared Clock
 * (Africa/Casablanca); check_out is exclusive, so a stay whose check-out is today is over.
 */
public enum ReservationScope {
    /**
     * Still ahead or in progress: CONFIRMED, or HELD with the hold still running at now, and check_out after today.
     * Soonest check-in first.
     */
    UPCOMING,
    /**
     * Every other reservation of the guest: CANCELLED, EXPIRED, a HELD whose hold has ended but the expiry job has not
     * swept yet, and a CONFIRMED stay whose check-out is today or earlier. Latest check-in first.
     */
    PAST
}
