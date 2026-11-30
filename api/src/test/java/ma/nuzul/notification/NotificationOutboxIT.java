package ma.nuzul.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import ma.nuzul.reservation.ReservationEvent;
import ma.nuzul.shared.outbox.EventHeaders;
import ma.nuzul.shared.outbox.Topics;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * Story 3.4: {@code reservation-events} to {@code email_outbox} through the real notification listener, against real
 * Kafka and Postgres.
 *
 * <p>Runs in the shared MockMvc test context (no extra containers). The listener is off in tests
 * ({@code app.notification.listener.enabled=false}); this class starts its container before the first test and stops
 * it after the last, like {@code SearchIndexerIT} does with the indexer. Every test uses fresh reservations and event
 * ids and asserts on those only: the listener also reads whatever other ITs in this context put on the topic.
 *
 * <p>Each test ends its sends with a held-event sentinel on the same key (so the same partition, after them): once the
 * sentinel is claimed, every record before it has been handled. A held event queues nothing, so it never moves a count.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@Timeout(120)
class NotificationOutboxIT {

    private static final Duration WAIT = Duration.ofSeconds(60);
    private static final String CONSUMER = "notification";

    @Autowired
    KafkaTemplate<String, String> kafka;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    Clock clock;

    @BeforeAll
    static void startListener(@Autowired KafkaListenerEndpointRegistry registry) {
        registry.getListenerContainer(CONSUMER).start();
    }

    @AfterAll
    static void stopListener(@Autowired KafkaListenerEndpointRegistry registry) {
        registry.getListenerContainer(CONSUMER).stop();
    }

    private UUID reservation(String status) {
        var fx = new ReserveFixtures(jdbc);
        return fx.reservation(fx.roomType("owner-" + UUID.randomUUID()), "guest-" + UUID.randomUUID(), status, null);
    }

    private void send(UUID reservationId, UUID eventId, String type, String status) throws Exception {
        String payload = """
                {"reservationId":"%s","hotelId":"%s","roomTypeId":"%s","checkIn":"2026-12-01",
                 "checkOut":"2026-12-03","rooms":1,"status":"%s","totalMad":"700.00",
                 "occurredAt":"2026-11-24T10:00:00Z"}
                """.formatted(reservationId, UUID.randomUUID(), UUID.randomUUID(), status);
        ProducerRecord<String, String> event =
                new ProducerRecord<>(Topics.RESERVATION_EVENTS, reservationId.toString(), payload);
        event.headers().add(EventHeaders.EVENT_ID, eventId.toString().getBytes(StandardCharsets.UTF_8));
        event.headers().add(EventHeaders.EVENT_TYPE, type.getBytes(StandardCharsets.UTF_8));
        kafka.send(event).get();
    }

    private UUID sendSentinel(UUID reservationId) throws Exception {
        UUID sentinel = UUID.randomUUID();
        send(reservationId, sentinel, ReservationEvent.HELD, "HELD");
        return sentinel;
    }

    private int claimed(UUID eventId) {
        return jdbc.queryForObject(
                "SELECT count(*) FROM processed_event WHERE consumer = ? AND event_id = ?",
                Integer.class,
                CONSUMER,
                eventId);
    }

    private void awaitClaimed(UUID eventId) {
        await().atMost(WAIT).until(() -> claimed(eventId) == 1);
    }

    private int outboxRows(UUID reservationId) {
        return jdbc.queryForObject(
                "SELECT count(*) FROM email_outbox WHERE reservation_id = ?", Integer.class, reservationId);
    }

    @Test
    void aConfirmedReservationQueuesOnePendingConfirmationEmailDueNow() throws Exception {
        UUID reservationId = reservation("CONFIRMED");
        UUID eventId = UUID.randomUUID();
        Instant before = clock.instant();

        send(reservationId, eventId, ReservationEvent.CONFIRMED, "CONFIRMED");
        awaitClaimed(sendSentinel(reservationId));

        assertThat(outboxRows(reservationId)).isEqualTo(1);
        assertThat(jdbc.queryForMap(
                        "SELECT event_id, kind, status, attempts FROM email_outbox WHERE reservation_id = ?",
                        reservationId))
                .containsEntry("event_id", eventId)
                .containsEntry("kind", "CONFIRMED")
                .containsEntry("status", "PENDING")
                .containsEntry("attempts", 0);
        Instant due = jdbc.queryForObject(
                        "SELECT next_attempt_at FROM email_outbox WHERE event_id = ?", OffsetDateTime.class, eventId)
                .toInstant();
        assertThat(due).isBetween(before.minusMillis(1), clock.instant().plusMillis(1));
    }

    @Test
    void aHeldReservationIsClaimedButQueuesNothing() throws Exception {
        UUID reservationId = reservation("HELD");
        UUID eventId = UUID.randomUUID();

        send(reservationId, eventId, ReservationEvent.HELD, "HELD");
        awaitClaimed(sendSentinel(reservationId));

        assertThat(claimed(eventId)).isEqualTo(1);
        assertThat(outboxRows(reservationId)).isZero();
    }

    @Test
    void anUnknownEventTypeIsClaimedButQueuesNothing() throws Exception {
        UUID reservationId = reservation("CONFIRMED");
        UUID eventId = UUID.randomUUID();

        send(reservationId, eventId, "ReservationRebooked", "CONFIRMED");
        awaitClaimed(sendSentinel(reservationId));

        assertThat(claimed(eventId)).isEqualTo(1);
        assertThat(outboxRows(reservationId)).isZero();
    }

    @Test
    void aDuplicateCancellationQueuesOneEmail() throws Exception {
        UUID reservationId = reservation("CANCELLED");
        UUID duplicate = UUID.randomUUID();

        send(reservationId, duplicate, ReservationEvent.CANCELLED, "CANCELLED");
        send(reservationId, duplicate, ReservationEvent.CANCELLED, "CANCELLED");
        awaitClaimed(sendSentinel(reservationId));

        assertThat(outboxRows(reservationId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT kind FROM email_outbox WHERE event_id = ?", String.class, duplicate))
                .isEqualTo("CANCELLED");
    }
}
