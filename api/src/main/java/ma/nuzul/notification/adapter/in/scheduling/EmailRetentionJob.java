package ma.nuzul.notification.adapter.in.scheduling;

import ma.nuzul.notification.application.EmailRetentionUseCase;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Nightly ({@code app.notification.retention-cron}, 03:45 by default, after the outbox's), one replica deletes the
 * SENT and SKIPPED guest email rows older than {@code app.notification.retention}. FAILED rows are kept for a person
 * to look at. Off with the sender.
 */
@Component
@ConditionalOnProperty(name = "app.notification.sender.enabled", havingValue = "true", matchIfMissing = true)
class EmailRetentionJob {

    static final String LOCK_NAME = "notification-retention";

    private final EmailRetentionUseCase retention;

    EmailRetentionJob(EmailRetentionUseCase retention) {
        this.retention = retention;
    }

    @Scheduled(cron = "${app.notification.retention-cron:0 45 3 * * *}")
    @SchedulerLock(name = LOCK_NAME, lockAtMostFor = "PT30M", lockAtLeastFor = "PT1M")
    void run() {
        retention.deleteExpired();
    }
}
