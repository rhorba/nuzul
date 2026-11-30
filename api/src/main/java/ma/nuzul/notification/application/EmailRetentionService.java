package ma.nuzul.notification.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Deletes SENT rows sent more than {@code app.notification.retention} ago and SKIPPED rows queued that long ago. A
 * SKIPPED row has no sent_at (nothing was sent) and is skipped at its first claim, seconds after it was queued (at
 * worst after its retries, about an hour): created_at is the one timestamp every row has, and the difference is noise
 * against a week. FAILED rows are kept until a person deals with them; PENDING rows are still to send. The cut-off is
 * on the application clock, like sent_at.
 */
@Service
class EmailRetentionService implements EmailRetentionUseCase {

    private static final Logger log = LoggerFactory.getLogger(EmailRetentionService.class);

    private final EmailOutboxStore store;
    private final Clock clock;
    private final Duration retention;

    EmailRetentionService(EmailOutboxStore store, Clock clock, NotificationProperties properties) {
        this.store = store;
        this.clock = clock;
        this.retention = properties.retention();
    }

    @Override
    public int deleteExpired() {
        Instant cutoff = clock.instant().minus(retention);
        int deleted = store.deleteFinishedBefore(cutoff);
        if (deleted > 0) {
            log.info("Deleted {} sent or skipped guest email row(s) older than {}", deleted, retention);
        }
        return deleted;
    }
}
