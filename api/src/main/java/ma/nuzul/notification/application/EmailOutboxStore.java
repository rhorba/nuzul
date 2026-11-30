package ma.nuzul.notification.application;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * Out-port: {@code email_outbox} as the sender, its gauge and its retention job see it. The claim and the marks run in
 * the caller's transaction, so a row's lock is held from its claim until its new state commits.
 */
public interface EmailOutboxStore {

    /**
     * Locks the PENDING row due soonest ({@code next_attempt_at <= now}), skipping rows another transaction holds.
     * Must run inside the transaction that then marks it.
     */
    Optional<PendingEmail> claimNextDue(Instant now);

    /**
     * Locks this row if it is still PENDING with the given attempt count and no other transaction holds it, due or
     * not: the second transaction that records a failure after the row's own transaction rolled back. A row whose
     * attempts changed meanwhile was handled by an overlapping run, so it answers empty and is left alone.
     */
    Optional<PendingEmail> lockPending(UUID id, int attempts);

    void markSent(UUID id, Instant sentAt);

    void markSkipped(UUID id);

    /** Stays PENDING with the new attempt count and error type, due again at {@code nextAttemptAt}. */
    void markRetry(UUID id, int attempts, String error, Instant nextAttemptAt);

    /** Parked: FAILED with the final attempt count and error type. */
    void markFailed(UUID id, int attempts, String error);

    /** Rows parked as FAILED: they need a person (set status back to PENDING to retry). */
    long failedCount();

    /**
     * Deletes SENT rows sent before {@code cutoff} and SKIPPED rows queued before it; PENDING and FAILED rows are never
     * touched.
     *
     * @return the rows deleted
     */
    int deleteFinishedBefore(Instant cutoff);
}
