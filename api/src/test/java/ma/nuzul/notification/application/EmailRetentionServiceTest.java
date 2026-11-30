package ma.nuzul.notification.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

/** Story 3.4: the retention cut-off is the application clock minus app.notification.retention. */
class EmailRetentionServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-30T03:45:00Z");

    @Test
    void deletesFinishedRowsOlderThanTheRetention() {
        EmailOutboxStore store = mock(EmailOutboxStore.class);
        when(store.deleteFinishedBefore(NOW.minus(Duration.ofDays(7)))).thenReturn(3);
        var properties = new NotificationProperties(
                "no-reply@nuzul.local",
                Duration.ofSeconds(5),
                50,
                8,
                Duration.ofSeconds(30),
                Duration.ofDays(7),
                "0 45 3 * * *");
        var service = new EmailRetentionService(store, Clock.fixed(NOW, ZoneOffset.UTC), properties);

        assertThat(service.deleteExpired()).isEqualTo(3);
        verify(store).deleteFinishedBefore(NOW.minus(Duration.ofDays(7)));
    }
}
