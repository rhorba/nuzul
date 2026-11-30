package ma.nuzul.notification.adapter.out.persistence;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import ma.nuzul.notification.application.EmailOutboxPort;
import ma.nuzul.notification.domain.EmailKind;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Inserts {@code email_outbox} rows with plain JDBC. MANDATORY: the row must commit with the consumer's claim on the
 * event, never on its own.
 */
@Repository
class JdbcEmailOutbox implements EmailOutboxPort {

    /*
     * ON CONFLICT on event_id only: processed_event already keeps a redelivered event from getting here, this is the
     * second line (a replay under another consumer name, a manual re-insert). Status, attempts and created_at take
     * their column defaults.
     */
    static final String INSERT = """
            INSERT INTO email_outbox (id, event_id, reservation_id, kind, next_attempt_at)
            VALUES (:id, :eventId, :reservationId, :kind, :nextAttemptAt)
            ON CONFLICT (event_id) DO NOTHING
            """;

    private final JdbcClient jdbc;

    JdbcEmailOutbox(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean enqueue(UUID eventId, UUID reservationId, EmailKind kind, Instant nextAttemptAt) {
        int inserted = jdbc.sql(INSERT)
                .param("id", UUID.randomUUID())
                .param("eventId", eventId)
                .param("reservationId", reservationId)
                .param("kind", kind.name())
                .param("nextAttemptAt", Timestamp.from(nextAttemptAt))
                .update();
        return inserted == 1;
    }
}
