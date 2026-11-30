package ma.nuzul.notification.adapter.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.notification.application.EmailOutboxStore;
import ma.nuzul.notification.application.PendingEmail;
import ma.nuzul.notification.domain.EmailKind;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Plain JDBC over {@code email_outbox} for the sender. The claim uses the partial index
 * {@code email_outbox_due (next_attempt_at) WHERE status = 'PENDING'}; the FAILED count and the nightly retention
 * delete scan the table, which retention keeps to about a week of email. Times come from the application clock (the
 * consumer queues rows due at its clock's now, so the sender compares against the same clock).
 */
@Repository
class JdbcEmailOutboxStore implements EmailOutboxStore {

    /** {@code id} breaks next_attempt_at ties, so the order is total and stable. */
    static final String CLAIM_NEXT_DUE = """
            SELECT id, event_id, reservation_id, kind, attempts
            FROM email_outbox
            WHERE status = 'PENDING' AND next_attempt_at <= :now
            ORDER BY next_attempt_at, id
            LIMIT 1
            FOR UPDATE SKIP LOCKED
            """;

    static final String LOCK_PENDING = """
            SELECT id, event_id, reservation_id, kind, attempts
            FROM email_outbox
            WHERE id = :id AND status = 'PENDING' AND attempts = :attempts
            FOR UPDATE SKIP LOCKED
            """;

    static final String MARK_SENT = "UPDATE email_outbox SET status = 'SENT', sent_at = :sentAt WHERE id = :id";

    static final String MARK_SKIPPED = "UPDATE email_outbox SET status = 'SKIPPED' WHERE id = :id";

    static final String MARK_RETRY = """
            UPDATE email_outbox SET attempts = :attempts, last_error = :error, next_attempt_at = :nextAttemptAt
            WHERE id = :id
            """;

    static final String MARK_FAILED = """
            UPDATE email_outbox SET status = 'FAILED', attempts = :attempts, last_error = :error
            WHERE id = :id
            """;

    static final String FAILED_COUNT = "SELECT count(*) FROM email_outbox WHERE status = 'FAILED'";

    /** SENT by when it was sent; SKIPPED (no sent_at) by when it was queued. */
    static final String DELETE_FINISHED_BEFORE = """
            DELETE FROM email_outbox
            WHERE (status = 'SENT' AND sent_at < :cutoff)
               OR (status = 'SKIPPED' AND created_at < :cutoff)
            """;

    private final JdbcClient jdbc;

    JdbcEmailOutboxStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<PendingEmail> claimNextDue(Instant now) {
        return jdbc.sql(CLAIM_NEXT_DUE)
                .param("now", Timestamp.from(now))
                .query(JdbcEmailOutboxStore::pendingEmail)
                .optional();
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<PendingEmail> lockPending(UUID id, int attempts) {
        return jdbc.sql(LOCK_PENDING)
                .param("id", id)
                .param("attempts", attempts)
                .query(JdbcEmailOutboxStore::pendingEmail)
                .optional();
    }

    private static PendingEmail pendingEmail(ResultSet rs, int rowNum) throws SQLException {
        return new PendingEmail(
                rs.getObject("id", UUID.class),
                rs.getObject("event_id", UUID.class),
                rs.getObject("reservation_id", UUID.class),
                EmailKind.valueOf(rs.getString("kind")),
                rs.getInt("attempts"));
    }

    @Override
    public void markSent(UUID id, Instant sentAt) {
        jdbc.sql(MARK_SENT)
                .param("id", id)
                .param("sentAt", Timestamp.from(sentAt))
                .update();
    }

    @Override
    public void markSkipped(UUID id) {
        jdbc.sql(MARK_SKIPPED).param("id", id).update();
    }

    @Override
    public void markRetry(UUID id, int attempts, String error, Instant nextAttemptAt) {
        jdbc.sql(MARK_RETRY)
                .param("id", id)
                .param("attempts", attempts)
                .param("error", error)
                .param("nextAttemptAt", Timestamp.from(nextAttemptAt))
                .update();
    }

    @Override
    public void markFailed(UUID id, int attempts, String error) {
        jdbc.sql(MARK_FAILED)
                .param("id", id)
                .param("attempts", attempts)
                .param("error", error)
                .update();
    }

    @Override
    public long failedCount() {
        return jdbc.sql(FAILED_COUNT).query(Long.class).single();
    }

    @Override
    public int deleteFinishedBefore(Instant cutoff) {
        return jdbc.sql(DELETE_FINISHED_BEFORE)
                .param("cutoff", Timestamp.from(cutoff))
                .update();
    }
}
