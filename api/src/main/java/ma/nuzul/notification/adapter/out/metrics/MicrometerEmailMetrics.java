package ma.nuzul.notification.adapter.out.metrics;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.EnumMap;
import java.util.Locale;
import java.util.Map;
import ma.nuzul.notification.application.EmailOutboxStore;
import ma.nuzul.notification.application.EmailOutcomes;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.notification.domain.EmailOutcome;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The guest email sender's metrics:
 *
 * <ul>
 *   <li>{@code notifications.sent} (Prometheus: {@code notifications_sent_total}), tagged {@code kind}
 *       (confirmed|cancelled|expired) and {@code outcome} (sent|skipped|retry|failed): what each handled row came to,
 *       counted by the replica that handled it. Every combination is registered up front, so each starts at 0. Tags
 *       hold no guest data.
 *   <li>{@code notifications.failed}: rows parked as FAILED, read from the table on each scrape (like
 *       {@code outbox.failed}), so every replica reports it; anything above 0 needs a person.
 * </ul>
 *
 * A failed gauge read reports NaN (no data) instead of throwing into the scrape, as OutboxMetrics does.
 */
@Component
class MicrometerEmailMetrics implements EmailOutcomes {

    static final String SENT = "notifications.sent";
    static final String FAILED = "notifications.failed";

    private static final Logger log = LoggerFactory.getLogger(MicrometerEmailMetrics.class);

    private final EmailOutboxStore store;
    private final Map<EmailKind, Map<EmailOutcome, Counter>> counters = new EnumMap<>(EmailKind.class);

    MicrometerEmailMetrics(EmailOutboxStore store, MeterRegistry registry) {
        this.store = store;
        for (EmailKind kind : EmailKind.values()) {
            Map<EmailOutcome, Counter> byOutcome = new EnumMap<>(EmailOutcome.class);
            for (EmailOutcome outcome : EmailOutcome.values()) {
                byOutcome.put(
                        outcome,
                        Counter.builder(SENT)
                                .description("Guest emails handled by the sender, by kind and outcome")
                                .tag("kind", kind.name().toLowerCase(Locale.ROOT))
                                .tag("outcome", outcome.tag())
                                .register(registry));
            }
            counters.put(kind, byOutcome);
        }
        Gauge.builder(FAILED, this, MicrometerEmailMetrics::failed)
                .description("Guest emails parked as FAILED after max-attempts failures")
                .register(registry);
    }

    @Override
    public void record(EmailKind kind, EmailOutcome outcome) {
        counters.get(kind).get(outcome).increment();
    }

    double failed() {
        try {
            return store.failedCount();
        } catch (RuntimeException e) {
            log.debug("Could not read {}", FAILED, e);
            return Double.NaN;
        }
    }
}
