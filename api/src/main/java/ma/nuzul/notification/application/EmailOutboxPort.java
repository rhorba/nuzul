package ma.nuzul.notification.application;

import java.time.Instant;
import java.util.UUID;
import ma.nuzul.notification.domain.EmailKind;

/**
 * Out-port: the {@code email_outbox} table, the queue the sender drains. A row holds ids and state only, never the
 * guest's name or email: those are read from the reservation when the email is sent.
 */
public interface EmailOutboxPort {

    /**
     * Inserts one PENDING row for the event, unless a row for that event id already exists.
     *
     * @return true when a row was inserted, false when the event already had one
     */
    boolean enqueue(UUID eventId, UUID reservationId, EmailKind kind, Instant nextAttemptAt);
}
