package ma.nuzul.notification.adapter.in.kafka;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.sql.SQLTransientConnectionException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import ma.nuzul.shared.outbox.InvalidEventHeaderException;
import ma.nuzul.shared.outbox.InvalidEventPayloadException;
import ma.nuzul.shared.outbox.ListenerErrorHandlers;
import ma.nuzul.shared.outbox.OutageRetryLog;
import ma.nuzul.shared.outbox.Topics;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.ListenerExecutionFailedException;
import org.springframework.kafka.listener.MessageListenerContainer;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.util.backoff.FixedBackOff;

/**
 * Story 3.4: the notification consumer waits out a Postgres outage instead of dead-lettering the event after 3 retries
 * (which would lose its guest email); every other failure keeps the standard bounded retries, and bad headers or
 * payloads still go straight to the DLT.
 */
class NotificationKafkaConfigTest {

    private static final int MAX_DELIVERIES = 50;

    private final List<Exception> recovered = new ArrayList<>();
    private final DefaultErrorHandler handler = NotificationKafkaConfig.withOutageRetry(
            ListenerErrorHandlers.standard((failed, e) -> recovered.add(e), new FixedBackOff(0, 3)),
            new FixedBackOff(0, FixedBackOff.UNLIMITED_ATTEMPTS),
            Clock.fixed(Instant.parse("2026-11-30T09:00:00Z"), ZoneOffset.UTC));

    private final ConsumerRecord<String, String> failedRecord =
            new ConsumerRecord<>(Topics.RESERVATION_EVENTS, 0, 42L, "key", "{\"guest\":\"secret-payload\"}");
    private final Consumer<?, ?> consumer = mock(Consumer.class);
    private final MessageListenerContainer container = mock(MessageListenerContainer.class);

    private final Logger outageLogger = (Logger) LoggerFactory.getLogger(OutageRetryLog.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    {
        when(container.isRunning()).thenReturn(true);
    }

    @BeforeEach
    void captureLogs() {
        logs.start();
        outageLogger.addAppender(logs);
    }

    @AfterEach
    void releaseLogs() {
        outageLogger.detachAppender(logs);
    }

    private int deliveriesUntilRecovered(Throwable cause) {
        int deliveries = 0;
        boolean done;
        do {
            deliveries++;
            done = handler.handleOne(
                    new ListenerExecutionFailedException("listener failed", cause), failedRecord, consumer, container);
        } while (!done && deliveries < MAX_DELIVERIES);
        return deliveries;
    }

    @Test
    void aPostgresOutageIsRetriedWithoutLimitAndNeverDeadLettered() {
        List<Throwable> outages = List.of(
                new CannotCreateTransactionException(
                        "Could not open JDBC Connection for transaction", new SQLTransientConnectionException()),
                new CannotGetJdbcConnectionException("pool exhausted", new SQLTransientConnectionException()),
                new DataAccessResourceFailureException("database down"),
                new QueryTimeoutException("statement timeout"));

        for (Throwable outage : outages) {
            assertThat(deliveriesUntilRecovered(outage)).as(outage.toString()).isEqualTo(MAX_DELIVERIES);
            deliveriesUntilRecovered(new IllegalStateException("reset the record's retry state"));
            recovered.clear();
        }
    }

    @Test
    void anOutageIsLoggedWithTheRecordPositionButNotThePayload() {
        deliveriesUntilRecovered(new DataAccessResourceFailureException("database down"));

        assertThat(logs.list.stream().filter(e -> e.getLevel() == Level.WARN).map(ILoggingEvent::getFormattedMessage))
                .singleElement()
                .satisfies(message -> assertThat(message)
                        .startsWith("Notification consumer")
                        .contains(Topics.RESERVATION_EVENTS + "-0@42")
                        .doesNotContain("secret-payload"));
    }

    @Test
    void anyOtherFailureKeepsTheBoundedRetriesThenTheDeadLetterTopic() {
        assertThat(deliveriesUntilRecovered(new DuplicateKeyException("duplicate")))
                .isEqualTo(4);
        assertThat(deliveriesUntilRecovered(new IllegalStateException("bug"))).isEqualTo(4);
        assertThat(recovered).hasSize(2);
    }

    @Test
    void badHeadersAndPayloadsStillGoStraightToTheDeadLetterTopic() {
        assertThat(deliveriesUntilRecovered(new InvalidEventPayloadException("no value")))
                .isEqualTo(1);
        assertThat(deliveriesUntilRecovered(new InvalidEventHeaderException("event-id header is missing")))
                .isEqualTo(1);
        assertThat(recovered).hasSize(2);
    }

    @Test
    void theListenerRunsOnThisFactoryUnderItsUnchangedName() throws Exception {
        KafkaListener listener = ReservationEventsListener.class
                .getDeclaredMethod("onEvent", ConsumerRecord.class)
                .getAnnotation(KafkaListener.class);

        assertThat(listener.containerFactory()).isEqualTo(NotificationKafkaConfig.CONTAINER_FACTORY);
        assertThat(listener.id()).isEqualTo("notification");
        assertThat(listener.groupId()).isEqualTo("notification");
    }
}
