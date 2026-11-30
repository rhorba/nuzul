package ma.nuzul.notification.adapter.in.scheduling;

import java.time.Duration;
import ma.nuzul.notification.application.NotificationProperties;
import ma.nuzul.notification.application.SendGuestEmailsUseCase;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Driving adapter: every {@code app.notification.interval} (fixed delay, so runs never overlap on a replica), one
 * replica sends a batch of due guest emails. The lock saves work rather than guarding correctness: rows are locked one
 * at a time while they are sent ({@code FOR UPDATE SKIP LOCKED}), so even two runs at once never send a row twice
 * (see the service). lockAtMostFor stays short so a crashed replica's lock frees quickly.
 *
 * <p>The startup check is a sizing heuristic, not a deadline: the sender starts no new send once
 * {@code app.notification.run-budget} is spent, and the budget plus one allowance for the last send (the three
 * {@code mail.smtp} timeouts added up) plus a margin must fit inside the lock. Those timeouts are per socket
 * operation, an SMTP exchange makes several reads (about six: greeting, EHLO, MAIL, RCPT, DATA, end of data) and DNS
 * resolution has no timeout here, so a pathological server can still hold the last send past the lock. That only
 * costs overlap, never a duplicate: correctness rests on SKIP LOCKED, not on the lock.
 */
@Component
@ConditionalOnProperty(name = "app.notification.sender.enabled", havingValue = "true", matchIfMissing = true)
class EmailSenderJob {

    static final String LOCK_NAME = "notification-sender";
    static final String LOCK_AT_MOST_FOR = "PT2M";

    /** Covers the row lock, the database reads and the commit around the last send; part of the heuristic. */
    static final Duration LOCK_MARGIN = Duration.ofSeconds(10);

    private final SendGuestEmailsUseCase sender;

    @Autowired
    EmailSenderJob(
            SendGuestEmailsUseCase sender,
            NotificationProperties properties,
            @Value("${spring.mail.properties.mail.smtp.connectiontimeout:5000}") long connectionTimeoutMs,
            @Value("${spring.mail.properties.mail.smtp.timeout:5000}") long readTimeoutMs,
            @Value("${spring.mail.properties.mail.smtp.writetimeout:5000}") long writeTimeoutMs) {
        Duration smtp = Duration.ofMillis(connectionTimeoutMs + readTimeoutMs + writeTimeoutMs);
        Duration lockAtMostFor = Duration.parse(LOCK_AT_MOST_FOR);
        Duration runBudget = properties.runBudget();
        if (runBudget.plus(smtp).plus(LOCK_MARGIN).compareTo(lockAtMostFor) >= 0) {
            throw new IllegalArgumentException("app.notification.run-budget plus an allowance of the mail.smtp"
                    + " timeouts (" + smtp + ") and a " + LOCK_MARGIN + " margin should leave room inside the sender"
                    + " lock's " + lockAtMostFor + "; was " + runBudget + " (a sizing check: SKIP LOCKED, not the"
                    + " lock, keeps a row from being sent twice)");
        }
        this.sender = sender;
    }

    @Scheduled(fixedDelayString = "${app.notification.interval:PT5S}")
    @SchedulerLock(name = LOCK_NAME, lockAtMostFor = LOCK_AT_MOST_FOR, lockAtLeastFor = "PT1S")
    void run() {
        sender.sendDue();
    }
}
