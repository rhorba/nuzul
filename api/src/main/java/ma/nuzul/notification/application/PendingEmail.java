package ma.nuzul.notification.application;

import java.util.UUID;
import ma.nuzul.notification.domain.EmailKind;

/**
 * One due {@code email_outbox} row, locked by the sender's transaction. Ids and state only, like the row itself.
 *
 * @param attempts failures so far
 */
public record PendingEmail(UUID id, UUID eventId, UUID reservationId, EmailKind kind, int attempts) {}
