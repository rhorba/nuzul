package ma.nuzul.notification.domain;

/**
 * Which guest email an {@code email_outbox} row stands for: one per reservation status change the guest is told
 * about. A hold is not mailed (the guest is still on the checkout page). Stored by name in {@code email_outbox.kind}.
 */
public enum EmailKind {
    CONFIRMED,
    CANCELLED,
    EXPIRED
}
