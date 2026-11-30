package ma.nuzul.notification.application;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.reservation.ReservationEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.slf4j.LoggerFactory;

/** Story 3.4: which reservation events become an email_outbox row (the SQL is in EmailOutboxIT). */
class EnqueueGuestEmailServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-30T09:00:00Z");

    record Enqueued(UUID eventId, UUID reservationId, EmailKind kind, Instant nextAttemptAt) {}

    private final List<Enqueued> rows = new ArrayList<>();
    private final EmailOutboxPort outbox = (eventId, reservationId, kind, nextAttemptAt) -> {
        rows.add(new Enqueued(eventId, reservationId, kind, nextAttemptAt));
        return true;
    };
    private final EnqueueGuestEmailService service =
            new EnqueueGuestEmailService(outbox, Clock.fixed(NOW, ZoneOffset.UTC));

    private final Logger logger = (Logger) LoggerFactory.getLogger(EnqueueGuestEmailService.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    {
        logs.start();
        logger.addAppender(logs);
    }

    @AfterEach
    void detach() {
        logger.detachAppender(logs);
    }

    @ParameterizedTest
    @CsvSource({
        ReservationEvent.CONFIRMED + ", CONFIRMED",
        ReservationEvent.CANCELLED + ", CANCELLED",
        ReservationEvent.EXPIRED + ", EXPIRED"
    })
    void aStatusChangeTheGuestIsToldAboutEnqueuesOnePendingEmailDueNow(String type, EmailKind kind) {
        UUID eventId = UUID.randomUUID();
        UUID reservationId = UUID.randomUUID();

        service.enqueue(eventId, type, reservationId);

        assertThat(rows).containsExactly(new Enqueued(eventId, reservationId, kind, NOW));
    }

    @Test
    void aHeldReservationEnqueuesNothingAndWarnsNothing() {
        service.enqueue(UUID.randomUUID(), ReservationEvent.HELD, UUID.randomUUID());

        assertThat(rows).isEmpty();
        assertThat(logs.list).noneMatch(e -> e.getLevel().isGreaterOrEqual(Level.WARN));
    }

    @Test
    void anUnknownEventTypeEnqueuesNothingAndWarnsWithTheTypeOnly() {
        UUID eventId = UUID.randomUUID();
        UUID reservationId = UUID.randomUUID();

        service.enqueue(eventId, "ReservationRebooked", reservationId);

        assertThat(rows).isEmpty();
        assertThat(logs.list)
                .filteredOn(e -> e.getLevel() == Level.WARN)
                .singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage())
                        .contains("ReservationRebooked")
                        .doesNotContain(eventId.toString())
                        .doesNotContain(reservationId.toString()));
    }
}
