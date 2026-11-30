package ma.nuzul.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import ma.nuzul.notification.application.EmailOutboxPort;
import ma.nuzul.notification.application.EmailOutboxStore;
import ma.nuzul.notification.application.PendingEmail;
import ma.nuzul.notification.domain.EmailKind;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

/** Story 3.4: the email_outbox table (V7) and its JDBC adapter, against real Postgres. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class EmailOutboxIT {

    private static final Instant DUE = Instant.parse("2026-11-30T09:00:00.123456Z");

    @Autowired
    EmailOutboxPort outbox;

    @Autowired
    EmailOutboxStore store;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    TransactionTemplate tx;

    private UUID reservation() {
        var fx = new ReserveFixtures(jdbc);
        return fx.reservation(
                fx.roomType("owner-" + UUID.randomUUID()), "guest-" + UUID.randomUUID(), "CONFIRMED", null);
    }

    private boolean enqueue(UUID eventId, UUID reservationId, EmailKind kind) {
        return tx.execute(status -> outbox.enqueue(eventId, reservationId, kind, DUE));
    }

    @Test
    void enqueueInsertsOnePendingRowDueAtTheGivenInstant() {
        UUID eventId = UUID.randomUUID();
        UUID reservationId = reservation();

        assertThat(enqueue(eventId, reservationId, EmailKind.CANCELLED)).isTrue();

        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM email_outbox WHERE event_id = ?", eventId);
        assertThat(row)
                .containsEntry("reservation_id", reservationId)
                .containsEntry("kind", "CANCELLED")
                .containsEntry("status", "PENDING")
                .containsEntry("attempts", 0)
                .containsEntry("last_error", null)
                .containsEntry("sent_at", null);
        assertThat(row.get("id")).isNotNull();
        assertThat(row.get("created_at")).isNotNull();
        assertThat(jdbc.queryForObject(
                                "SELECT next_attempt_at FROM email_outbox WHERE event_id = ?",
                                OffsetDateTime.class,
                                eventId)
                        .toInstant())
                .isEqualTo(DUE.truncatedTo(ChronoUnit.MICROS));
    }

    @Test
    void aSecondEnqueueOfTheSameEventInsertsNothing() {
        UUID eventId = UUID.randomUUID();
        UUID reservationId = reservation();

        assertThat(enqueue(eventId, reservationId, EmailKind.CONFIRMED)).isTrue();
        assertThat(enqueue(eventId, reservationId, EmailKind.CONFIRMED)).isFalse();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM email_outbox WHERE event_id = ?", Integer.class, eventId))
                .isEqualTo(1);
    }

    @Test
    void enqueueOutsideATransactionIsRefused() {
        assertThatThrownBy(() -> outbox.enqueue(UUID.randomUUID(), reservation(), EmailKind.EXPIRED, DUE))
                .isInstanceOf(IllegalTransactionStateException.class);
    }

    @Test
    void aRowForAnUnknownReservationIsRefused() {
        assertThatThrownBy(() -> enqueue(UUID.randomUUID(), UUID.randomUUID(), EmailKind.CONFIRMED))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void theTableRefusesAnUnknownKindOrStatus() {
        UUID reservationId = reservation();
        String insert = "INSERT INTO email_outbox (id, event_id, reservation_id, kind, status, next_attempt_at)"
                + " VALUES (?, ?, ?, ?, ?, now())";

        assertThatThrownBy(() ->
                        jdbc.update(insert, UUID.randomUUID(), UUID.randomUUID(), reservationId, "HELD", "PENDING"))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update(
                        insert, UUID.randomUUID(), UUID.randomUUID(), reservationId, "CONFIRMED", "RETRYING"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void theTableHoldsNoGuestContactAndIndexesDuePendingRows() {
        assertThat(jdbc.queryForList(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = 'email_outbox'",
                        String.class))
                .containsExactlyInAnyOrder(
                        "id",
                        "event_id",
                        "reservation_id",
                        "kind",
                        "status",
                        "attempts",
                        "next_attempt_at",
                        "last_error",
                        "created_at",
                        "sent_at");
        assertThat(jdbc.queryForObject(
                        "SELECT indexdef FROM pg_indexes WHERE tablename = 'email_outbox' AND indexname = 'email_outbox_due'",
                        String.class))
                .contains("(next_attempt_at)")
                .contains("WHERE (status = 'PENDING'::text)");
    }

    @Test
    void lockPendingLocksAPendingRowWithTheSameAttemptsWhetherDueOrNotAndNothingElse() {
        UUID eventId = UUID.randomUUID();
        UUID reservationId = reservation();
        enqueue(eventId, reservationId, EmailKind.CANCELLED);
        jdbc.update(
                "UPDATE email_outbox SET attempts = 3, next_attempt_at = now() + interval '1 hour' WHERE event_id = ?",
                eventId);
        UUID id = jdbc.queryForObject("SELECT id FROM email_outbox WHERE event_id = ?", UUID.class, eventId);

        Optional<PendingEmail> pending = tx.execute(status -> store.lockPending(id, 3));
        assertThat(pending).contains(new PendingEmail(id, eventId, reservationId, EmailKind.CANCELLED, 3));

        // An overlapping run counted another attempt meanwhile: the row is no longer the one that failed.
        Optional<PendingEmail> changed = tx.execute(status -> store.lockPending(id, 2));
        assertThat(changed).isEmpty();

        jdbc.update("UPDATE email_outbox SET status = 'FAILED' WHERE id = ?", id);
        Optional<PendingEmail> failed = tx.execute(status -> store.lockPending(id, 3));
        assertThat(failed).isEmpty();
    }
}
