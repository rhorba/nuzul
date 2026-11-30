package ma.nuzul.notification.adapter.in.scheduling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import java.time.Duration;
import ma.nuzul.notification.application.EmailRetentionUseCase;
import ma.nuzul.notification.application.NotificationProperties;
import ma.nuzul.notification.application.SendGuestEmailsUseCase;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;

/** Story 3.4: the sender and retention jobs' wiring, and the startup guard that keeps a run inside its lock. */
class EmailJobsTest {

    private final SendGuestEmailsUseCase sender = mock(SendGuestEmailsUseCase.class);
    private final EmailRetentionUseCase retention = mock(EmailRetentionUseCase.class);

    private static NotificationProperties properties(Duration runBudget) {
        return new NotificationProperties(
                "no-reply@nuzul.local", Duration.ofSeconds(5), 50, 8, runBudget, Duration.ofDays(7), "0 45 3 * * *");
    }

    @Test
    void theDefaultBudgetPlusTheSmtpTimeoutsFitsInsideTheLock() {
        assertThatCode(() -> new EmailSenderJob(sender, properties(Duration.ofSeconds(30)), 5000, 5000, 5000))
                .doesNotThrowAnyException();
    }

    @Test
    void aBudgetThatCouldOutliveTheLockIsRefusedAtStartup() {
        // 100 s + 15 s of SMTP timeouts + the 10 s margin reaches the 2-minute lock.
        assertThatThrownBy(() -> new EmailSenderJob(sender, properties(Duration.ofSeconds(100)), 5000, 5000, 5000))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("app.notification.run-budget");
        // 30 s + 90 s connect timeout + 10 s + the margin: a slow-SMTP setting alone can break it too.
        assertThatThrownBy(() -> new EmailSenderJob(sender, properties(Duration.ofSeconds(30)), 90000, 5000, 5000))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void eachRunSendsOneBatch() {
        new EmailSenderJob(sender, properties(Duration.ofSeconds(30)), 5000, 5000, 5000).run();

        verify(sender).sendDue();
    }

    @Test
    void theRetentionJobDeletesExpiredRows() {
        new EmailRetentionJob(retention).run();

        verify(retention).deleteExpired();
    }

    @Test
    void bothJobsRunUnderTheirOwnShedLockLock() throws Exception {
        SchedulerLock send = EmailSenderJob.class.getDeclaredMethod("run").getAnnotation(SchedulerLock.class);
        SchedulerLock purge = EmailRetentionJob.class.getDeclaredMethod("run").getAnnotation(SchedulerLock.class);

        assertThat(send.name()).isEqualTo("notification-sender");
        assertThat(send.lockAtMostFor()).isEqualTo(EmailSenderJob.LOCK_AT_MOST_FOR);
        assertThat(purge.name()).isEqualTo("notification-retention");
        assertThat(EmailSenderJob.class
                        .getDeclaredMethod("run")
                        .getAnnotation(Scheduled.class)
                        .fixedDelayString())
                .isEqualTo("${app.notification.interval:PT5S}");
        assertThat(EmailRetentionJob.class
                        .getDeclaredMethod("run")
                        .getAnnotation(Scheduled.class)
                        .cron())
                .isEqualTo("${app.notification.retention-cron:0 45 3 * * *}");
    }
}
