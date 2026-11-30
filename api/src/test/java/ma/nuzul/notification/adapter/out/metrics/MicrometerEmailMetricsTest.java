package ma.nuzul.notification.adapter.out.metrics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import ma.nuzul.notification.application.EmailOutboxStore;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.notification.domain.EmailOutcome;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

/** Story 3.4: the sender's counter (kind x outcome) and the parked-email gauge, read fail-soft like OutboxMetrics. */
class MicrometerEmailMetricsTest {

    private final EmailOutboxStore store = mock(EmailOutboxStore.class);
    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();

    /** Held in a field: a gauge keeps only a weak reference (in the app, the Spring singleton holds it). */
    private final MicrometerEmailMetrics metrics = new MicrometerEmailMetrics(store, registry);

    private double count(EmailKind kind, EmailOutcome outcome) {
        return registry.get(MicrometerEmailMetrics.SENT)
                .tag("kind", kind.name().toLowerCase())
                .tag("outcome", outcome.tag())
                .counter()
                .count();
    }

    @Test
    void eachOutcomeIsCountedByKindAndOutcome() {
        metrics.record(EmailKind.CONFIRMED, EmailOutcome.SENT);
        metrics.record(EmailKind.CONFIRMED, EmailOutcome.SENT);
        metrics.record(EmailKind.CANCELLED, EmailOutcome.SKIPPED);

        assertThat(count(EmailKind.CONFIRMED, EmailOutcome.SENT)).isEqualTo(2);
        assertThat(count(EmailKind.CANCELLED, EmailOutcome.SKIPPED)).isEqualTo(1);
        assertThat(count(EmailKind.EXPIRED, EmailOutcome.FAILED)).isZero();
    }

    @Test
    void theCounterIsExportedAsNotificationsSentTotal() {
        assertThat(MicrometerEmailMetrics.SENT).isEqualTo("notifications.sent");
        assertThat(registry.get(MicrometerEmailMetrics.SENT).counters()).hasSize(12);
    }

    @Test
    void theFailedGaugeReadsTheStoreOnEachScrape() {
        when(store.failedCount()).thenReturn(2L, 5L);

        assertThat(registry.get(MicrometerEmailMetrics.FAILED).gauge().value()).isEqualTo(2);
        assertThat(registry.get(MicrometerEmailMetrics.FAILED).gauge().value()).isEqualTo(5);
    }

    @Test
    void aFailedReadReportsNoDataInsteadOfThrowingIntoTheScrape() {
        when(store.failedCount()).thenThrow(new DataAccessResourceFailureException("down"));

        assertThat(registry.get(MicrometerEmailMetrics.FAILED).gauge().value()).isNaN();
    }
}
