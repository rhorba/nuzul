package ma.nuzul.notification;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import ma.nuzul.notification.application.EmailRetentionUseCase;
import ma.nuzul.notification.application.SendGuestEmailsUseCase;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Story 3.4: the guest email sender end to end, against real Postgres and a real SMTP server (Mailpit, whose HTTP API
 * shows what arrived). The sender is off in tests ({@code app.notification.sender.enabled=false}); each test queues
 * its own rows and runs the sender by hand, as the scheduled job would.
 *
 * <p>Runs in the shared plain test context (Mailpit is in {@link TestcontainersConfiguration}, one container per JVM),
 * so the outbox may also hold rows other ITs queued: a run sends or skips those as well, and every assertion here is
 * about this test's own rows and Message-IDs.
 *
 * <p>"SMTP down" ({@link #withSmtpDown}) points the context's mail sender at a closed port for the duration of the test
 * (connection refused, as with a stopped server) and puts it back afterwards. That mutates the {@link
 * JavaMailSenderImpl} singleton shared by every test class in this cached context: it is safe only because the sender
 * job is disabled in tests ({@code app.notification.sender.enabled=false}, so nothing else sends meanwhile) and ITs run
 * sequentially in one JVM. Enabling the scheduled sender or parallel test execution would break that assumption.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MailpitIT {

    /** Plenty for the rows other ITs may have left due (each run handles up to batch-size, 50). */
    private static final int MAX_RUNS = 20;

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    @Autowired
    SendGuestEmailsUseCase sender;

    @Autowired
    EmailRetentionUseCase retention;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    JavaMailSenderImpl javaMail;

    @Autowired
    JsonMapper json;

    @Autowired
    Clock clock;

    /** A reservation in {@code status} whose guest has an address no other test uses. */
    private UUID reservation(String status, String guestEmail) {
        var fx = new ReserveFixtures(jdbc);
        UUID id = fx.reservation(fx.roomType("owner-" + UUID.randomUUID()), "guest-" + UUID.randomUUID(), status, null);
        jdbc.update("UPDATE reservation SET guest_email = ? WHERE id = ?", guestEmail, id);
        return id;
    }

    private static String freshAddress() {
        return "guest-" + UUID.randomUUID() + "@test.ma";
    }

    /** Queues a row due a minute ago, as the consumer would have; returns its event id. */
    private UUID queue(UUID reservationId, String kind, int attempts) {
        UUID eventId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO email_outbox (id, event_id, reservation_id, kind, attempts, next_attempt_at)
                VALUES (?, ?, ?, ?, ?, now() - interval '1 minute')
                """, UUID.randomUUID(), eventId, reservationId, kind, attempts);
        return eventId;
    }

    private Map<String, Object> row(UUID eventId) {
        return jdbc.queryForMap("SELECT * FROM email_outbox WHERE event_id = ?", eventId);
    }

    private boolean due(UUID eventId) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT status = 'PENDING' AND next_attempt_at <= ? FROM email_outbox WHERE event_id = ?",
                Boolean.class,
                Timestamp.from(clock.instant()),
                eventId));
    }

    /** Runs the sender until the row is no longer due (handled, or pushed back after a failure). */
    private void sendUntilHandled(UUID eventId) {
        for (int run = 0; run < MAX_RUNS && due(eventId); run++) {
            sender.sendDue();
        }
        assertThat(due(eventId))
                .as("row %s still due after %d runs", eventId, MAX_RUNS)
                .isFalse();
    }

    /** Points the mail sender at a port nothing listens on while {@code body} runs. */
    private void withSmtpDown(Runnable body) throws IOException {
        int closedPort;
        try (var socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        int port = javaMail.getPort();
        javaMail.setPort(closedPort);
        try {
            body.run();
        } finally {
            javaMail.setPort(port);
        }
    }

    private JsonNode get(String path) throws Exception {
        HttpResponse<String> response = HTTP.send(
                HttpRequest.newBuilder(URI.create(TestcontainersConfiguration.MAILPIT.apiUrl() + path))
                        .GET()
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as("GET %s", path).isEqualTo(200);
        return json.readTree(response.body());
    }

    /** Mailpit's summaries of the messages with this Message-ID (Mailpit shows it without the angle brackets). */
    private List<JsonNode> messagesWithId(UUID eventId) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode message : get("/api/v1/messages?limit=1000").get("messages")) {
            if ((eventId + "@nuzul").equals(message.get("MessageID").asString())) {
                found.add(message);
            }
        }
        return found;
    }

    private List<JsonNode> messagesTo(String address) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode message : get("/api/v1/messages?limit=1000").get("messages")) {
            for (JsonNode to : message.get("To")) {
                if (address.equals(to.get("Address").asString())) {
                    found.add(message);
                }
            }
        }
        return found;
    }

    @Test
    void aConfirmedReservationGetsExactlyOneBilingualEmailWithTheEventsMessageId() throws Exception {
        String guest = freshAddress();
        UUID reservationId = reservation("CONFIRMED", guest);
        UUID eventId = queue(reservationId, "CONFIRMED", 0);

        sendUntilHandled(eventId);

        assertThat(row(eventId)).containsEntry("status", "SENT").containsEntry("attempts", 0);
        assertThat(row(eventId).get("sent_at")).isNotNull();

        assertThat(messagesTo(guest)).hasSize(1);
        JsonNode summary = messagesWithId(eventId).getFirst();
        assertThat(summary.get("Subject").asString())
                .isEqualTo("Réservation confirmée / Reservation confirmed — Riad Test");
        assertThat(summary.get("From").get("Address").asString()).isEqualTo("no-reply@nuzul.local");

        JsonNode message = get("/api/v1/message/" + summary.get("ID").asString());
        assertThat(message.get("MessageID").asString()).isEqualTo(eventId + "@nuzul");
        assertThat(message.get("Text").asString())
                .contains("Réservation confirmée")
                .contains("Reservation confirmed")
                .contains("Test Guest")
                .contains("Marrakech")
                .contains("700.00 MAD")
                .contains(reservationId.toString());
        assertThat(message.get("Text").asString().indexOf("Bonjour"))
                .isLessThan(message.get("Text").asString().indexOf("Hello"));
        assertThat(message.get("HTML").asString())
                .contains("Réservation confirmée")
                .contains("Reservation confirmed")
                .contains("lang=\"fr\"")
                .contains("lang=\"en\"");

        JsonNode headers = get("/api/v1/message/" + summary.get("ID").asString() + "/headers");
        assertThat(headers.get("Message-Id").get(0).asString()).isEqualTo("<" + eventId + "@nuzul>");
        // The message itself is multipart/alternative (text, then HTML), with no mixed or related wrapper.
        assertThat(headers.get("Content-Type").get(0).asString()).startsWith("multipart/alternative");
    }

    @Test
    void anEmailTheReservationHasMovedOnFromIsSkippedAndNeverSent() throws Exception {
        String guest = freshAddress();
        UUID eventId = queue(reservation("CANCELLED", guest), "CONFIRMED", 0);

        sendUntilHandled(eventId);

        assertThat(row(eventId))
                .containsEntry("status", "SKIPPED")
                .containsEntry("attempts", 0)
                .containsEntry("sent_at", null);
        assertThat(messagesTo(guest)).isEmpty();
        assertThat(messagesWithId(eventId)).isEmpty();
    }

    @Test
    void anSmtpOutageSchedulesARetryAndTheEmailGoesOutOnceTheServerIsBack() throws Exception {
        String guest = freshAddress();
        UUID eventId = queue(reservation("CANCELLED", guest), "CANCELLED", 0);
        Instant before = clock.instant();

        withSmtpDown(() -> sendUntilHandled(eventId));

        Map<String, Object> failed = row(eventId);
        assertThat(failed)
                .containsEntry("status", "PENDING")
                .containsEntry("attempts", 1)
                .containsEntry("last_error", "MailSendException")
                .containsEntry("sent_at", null);
        Instant next = (jdbc.queryForObject(
                        "SELECT next_attempt_at FROM email_outbox WHERE event_id = ?", OffsetDateTime.class, eventId))
                .toInstant();
        assertThat(next).isBetween(before.plusSeconds(29), clock.instant().plusSeconds(31));
        assertThat(messagesTo(guest)).isEmpty();

        // The 30 s back-off has passed.
        jdbc.update(
                "UPDATE email_outbox SET next_attempt_at = now() - interval '1 second' WHERE event_id = ?", eventId);
        sendUntilHandled(eventId);

        assertThat(row(eventId)).containsEntry("status", "SENT").containsEntry("attempts", 1);
        assertThat(messagesTo(guest)).hasSize(1);
        assertThat(messagesWithId(eventId)).hasSize(1);
    }

    @Test
    void theFailureThatReachesMaxAttemptsParksTheRowAsFailed() throws Exception {
        String guest = freshAddress();
        UUID eventId = queue(reservation("EXPIRED", guest), "EXPIRED", 7);

        withSmtpDown(() -> sendUntilHandled(eventId));

        assertThat(row(eventId))
                .containsEntry("status", "FAILED")
                .containsEntry("attempts", 8)
                .containsEntry("last_error", "MailSendException");
        assertThat(messagesTo(guest)).isEmpty();

        sender.sendDue();
        assertThat(row(eventId)).containsEntry("status", "FAILED").containsEntry("attempts", 8);
    }

    @Test
    void anAddressTheMessageCannotTakeParksTheRowAtOnce() throws Exception {
        UUID eventId = queue(reservation("CONFIRMED", "not an address <<"), "CONFIRMED", 0);

        sendUntilHandled(eventId);

        assertThat(row(eventId))
                .containsEntry("status", "FAILED")
                .containsEntry("attempts", 1)
                .containsEntry("last_error", "AddressException");
        assertThat(messagesWithId(eventId)).isEmpty();
    }

    /** A row in {@code status}, queued and (when sentDaysAgo is not null) sent that many days ago; never due. */
    private UUID insertAged(UUID reservationId, String status, int createdDaysAgo, Integer sentDaysAgo) {
        UUID eventId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO email_outbox (id, event_id, reservation_id, kind, status, next_attempt_at, created_at, sent_at)
                VALUES (?, ?, ?, 'CONFIRMED', ?, now() + interval '1 day', now() - make_interval(days => ?::int),
                        now() - make_interval(days => ?::int))
                """, UUID.randomUUID(), eventId, reservationId, status, createdDaysAgo, sentDaysAgo);
        return eventId;
    }

    @Test
    void retentionDeletesOldSentAndSkippedRowsAndKeepsFailedPendingAndRecentOnes() {
        UUID reservationId = reservation("CONFIRMED", freshAddress());
        UUID oldSent = insertAged(reservationId, "SENT", 9, 8);
        // SENT goes by sent_at: queued long ago, but sent yesterday, so kept.
        UUID recentSent = insertAged(reservationId, "SENT", 30, 1);
        // SKIPPED goes by created_at (it has no sent_at).
        UUID oldSkipped = insertAged(reservationId, "SKIPPED", 8, null);
        UUID recentSkipped = insertAged(reservationId, "SKIPPED", 6, null);
        UUID oldFailed = insertAged(reservationId, "FAILED", 30, null);
        UUID oldPending = insertAged(reservationId, "PENDING", 30, null);

        assertThat(retention.deleteExpired()).isGreaterThanOrEqualTo(2);

        assertThat(jdbc.queryForList(
                        "SELECT event_id FROM email_outbox WHERE reservation_id = ?", UUID.class, reservationId))
                .containsExactlyInAnyOrder(recentSent, recentSkipped, oldFailed, oldPending)
                .doesNotContain(oldSent, oldSkipped);
    }
}
