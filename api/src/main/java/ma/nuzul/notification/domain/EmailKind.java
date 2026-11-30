package ma.nuzul.notification.domain;

/**
 * Which guest email an {@code email_outbox} row stands for: one per reservation status change the guest is told
 * about. A hold is not mailed (the guest is still on the checkout page). Stored by name in {@code email_outbox.kind}.
 * Each name is also the reservation status the email announces.
 */
public enum EmailKind {
    CONFIRMED,
    CANCELLED,
    EXPIRED;

    /**
     * Whether this email still tells the truth: the reservation is still in the status it announces. A confirmation
     * still queued when the guest has already cancelled would be stale (and contradict the cancellation email), so it
     * is skipped, never sent late.
     *
     * @param reservationStatus the reservation's current status name, as reservation publishes it
     */
    public boolean isCurrentFor(String reservationStatus) {
        return name().equals(reservationStatus);
    }
}
