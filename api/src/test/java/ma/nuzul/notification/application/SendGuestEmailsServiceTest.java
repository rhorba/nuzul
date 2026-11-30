package ma.nuzul.notification.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import ma.nuzul.catalog.HotelSnapshot;
import ma.nuzul.catalog.HotelSnapshots;
import ma.nuzul.notification.application.SendGuestEmailsUseCase.SendResult;
import ma.nuzul.notification.application.SendGuestEmailsUseCase.Stop;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.reservation.ReservationContact;
import ma.nuzul.reservation.ReservationContacts;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.transaction.support.TransactionOperations;

/** Story 3.4: what the sender does with each due row (the SQL is in JdbcEmailOutboxStore / MailpitIT). */
class SendGuestEmailsServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-30T09:00:00Z");
    private static final String GUEST_NAME = "Yasmine Secret";
    private static final String GUEST_EMAIL = "yasmine.secret@example.ma";

    /** The outbox as a queue of due rows, recording every state change. */
    private static final class FakeStore implements EmailOutboxStore {

        final Deque<PendingEmail> due = new ArrayDeque<>();
        final List<String> calls = new ArrayList<>();
        final List<Instant> claimedAt = new ArrayList<>();

        @Nullable
        Instant retryAt;

        @Override
        public Optional<PendingEmail> claimNextDue(Instant now) {
            claimedAt.add(now);
            return Optional.ofNullable(due.poll());
        }

        @Override
        public Optional<PendingEmail> lockPending(UUID id, int attempts) {
            calls.add("lock " + id);
            return Optional.ofNullable(locked.get(id)).filter(row -> row.attempts() == attempts);
        }

        /** What lockPending answers: the rows still PENDING after a rollback (as the database would hold them). */
        final Map<UUID, PendingEmail> locked = new HashMap<>();

        @Nullable
        RuntimeException markSentFailure;

        @Override
        public void markSent(UUID id, Instant sentAt) {
            if (markSentFailure != null) {
                throw markSentFailure;
            }
            calls.add("sent " + id + " at " + sentAt);
        }

        @Override
        public void markSkipped(UUID id) {
            calls.add("skipped " + id);
        }

        @Override
        public void markRetry(UUID id, int attempts, String error, Instant nextAttemptAt) {
            retryAt = nextAttemptAt;
            calls.add("retry " + id + " attempts=" + attempts + " error=" + error);
        }

        @Override
        public void markFailed(UUID id, int attempts, String error) {
            calls.add("failed " + id + " attempts=" + attempts + " error=" + error);
        }

        @Override
        public long failedCount() {
            throw new UnsupportedOperationException("not used here");
        }

        @Override
        public int deleteFinishedBefore(Instant cutoff) {
            throw new UnsupportedOperationException("not used here");
        }
    }

    private final FakeStore store = new FakeStore();
    private final Map<UUID, ReservationContact> reservations = new HashMap<>();
    private final UUID hotelId = UUID.randomUUID();
    private final HotelSnapshots hotels = new HotelSnapshots() {
        @Override
        public Optional<HotelSnapshot> find(UUID id) {
            return id.equals(hotelId)
                    ? Optional.of(new HotelSnapshot(
                            hotelId, "Riad Atlas", "Marrakech", null, null, 4, List.of(), true, List.of()))
                    : Optional.empty();
        }

        @Override
        public List<HotelSnapshot> activePage(@Nullable UUID afterId, int limit) {
            throw new UnsupportedOperationException("not used here");
        }
    };
    private final ReservationContacts contacts = id -> Optional.ofNullable(reservations.get(id));

    private final List<EmailContent> rendered = new ArrayList<>();
    private @Nullable EmailDeliveryException renderFailure;
    private final EmailRenderer renderer = (kind, content) -> {
        if (renderFailure != null) {
            throw renderFailure;
        }
        rendered.add(content);
        return new RenderedEmail("subject " + kind, "text", "<p>html</p>");
    };

    private final List<OutgoingEmail> sent = new ArrayList<>();
    private @Nullable EmailDeliveryException sendFailure;
    private final MailSenderPort mail = email -> {
        if (sendFailure != null) {
            throw sendFailure;
        }
        sent.add(email);
    };

    private final List<String> outcomes = new ArrayList<>();
    private final EmailOutcomes metrics = (kind, outcome) -> outcomes.add(kind + ":" + outcome.tag());

    private final AtomicLong nanos = new AtomicLong();

    private int maxAttempts = 8;
    private int batchSize = 50;
    private Duration runBudget = Duration.ofSeconds(30);

    private final Logger logger = (Logger) LoggerFactory.getLogger(SendGuestEmailsService.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @BeforeEach
    void captureLogs() {
        logs.start();
        logger.addAppender(logs);
    }

    @AfterEach
    void releaseLogs() {
        logger.detachAppender(logs);
    }

    private SendGuestEmailsService service() {
        var properties = new NotificationProperties(
                "no-reply@nuzul.local",
                Duration.ofSeconds(5),
                batchSize,
                maxAttempts,
                runBudget,
                Duration.ofDays(7),
                "0 45 3 * * *");
        return new SendGuestEmailsService(
                store,
                contacts,
                hotels,
                renderer,
                mail,
                metrics,
                TransactionOperations.withoutTransaction(),
                Clock.fixed(NOW, ZoneOffset.UTC),
                properties,
                nanos::get);
    }

    private PendingEmail queue(EmailKind kind, String reservationStatus, int attempts) {
        UUID reservationId = UUID.randomUUID();
        reservations.put(
                reservationId,
                new ReservationContact(
                        reservationId,
                        hotelId,
                        UUID.randomUUID(),
                        GUEST_NAME,
                        GUEST_EMAIL,
                        LocalDate.of(2026, 12, 1),
                        LocalDate.of(2026, 12, 4),
                        2,
                        reservationStatus,
                        new BigDecimal("2100.5")));
        var row = new PendingEmail(UUID.randomUUID(), UUID.randomUUID(), reservationId, kind, attempts);
        store.due.add(row);
        store.locked.put(row.id(), row);
        return row;
    }

    private List<String> logLines() {
        return logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    }

    @Test
    void aCurrentEmailIsSentToTheGuestWithADeterministicMessageIdAndMarkedSent() {
        PendingEmail row = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(1, 0, 0, 0, Stop.DRAINED));
        assertThat(sent).singleElement().satisfies(email -> {
            assertThat(email.to()).isEqualTo(GUEST_EMAIL);
            assertThat(email.messageId()).isEqualTo("<" + row.eventId() + "@nuzul>");
            assertThat(email.content().subject()).isEqualTo("subject CONFIRMED");
        });
        assertThat(rendered)
                .singleElement()
                .isEqualTo(new EmailContent(
                        row.reservationId(),
                        GUEST_NAME,
                        "Riad Atlas",
                        "Marrakech",
                        LocalDate.of(2026, 12, 1),
                        LocalDate.of(2026, 12, 4),
                        3,
                        2,
                        new BigDecimal("2100.5")));
        assertThat(store.calls).containsExactly("sent " + row.id() + " at " + NOW);
        assertThat(outcomes).containsExactly("CONFIRMED:sent");
        assertThat(store.claimedAt).first().isEqualTo(NOW);
    }

    @Test
    void anEmailWhoseReservationMovedOnIsSkippedWithoutSending() {
        PendingEmail stale = queue(EmailKind.CONFIRMED, "CANCELLED", 0);

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(0, 1, 0, 0, Stop.DRAINED));
        assertThat(sent).isEmpty();
        assertThat(rendered).isEmpty();
        assertThat(store.calls).containsExactly("skipped " + stale.id());
        assertThat(outcomes).containsExactly("CONFIRMED:skipped");
    }

    @Test
    void anEmailForAnUnknownReservationIsSkipped() {
        PendingEmail orphan = queue(EmailKind.EXPIRED, "EXPIRED", 0);
        reservations.clear();

        service().sendDue();

        assertThat(sent).isEmpty();
        assertThat(store.calls).containsExactly("skipped " + orphan.id());
        assertThat(outcomes).containsExactly("EXPIRED:skipped");
    }

    @Test
    void aSendFailureCountsAnAttemptRecordsTheErrorTypeAndBacksOff() {
        PendingEmail row = queue(EmailKind.CANCELLED, "CANCELLED", 2);
        sendFailure = new EmailDeliveryException("MailSendException");

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(0, 0, 1, 0, Stop.DRAINED));
        assertThat(store.calls).containsExactly("retry " + row.id() + " attempts=3 error=MailSendException");
        assertThat(store.retryAt).isEqualTo(NOW.plusSeconds(120));
        assertThat(outcomes).containsExactly("CANCELLED:retry");
    }

    @Test
    void aRenderingFailureIsRetriedLikeASendFailure() {
        PendingEmail row = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        renderFailure = new EmailDeliveryException("TemplateInputException");

        service().sendDue();

        assertThat(sent).isEmpty();
        assertThat(store.calls).containsExactly("retry " + row.id() + " attempts=1 error=TemplateInputException");
        assertThat(store.retryAt).isEqualTo(NOW.plusSeconds(30));
    }

    @Test
    void aHotelCatalogNoLongerKnowsIsRetriedAsAFailure() {
        PendingEmail row = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        ReservationContact c = reservations.get(row.reservationId());
        reservations.put(
                row.reservationId(),
                new ReservationContact(
                        c.reservationId(),
                        UUID.randomUUID(),
                        c.roomTypeId(),
                        c.guestName(),
                        c.guestEmail(),
                        c.checkIn(),
                        c.checkOut(),
                        c.rooms(),
                        c.status(),
                        c.totalMad()));

        service().sendDue();

        assertThat(sent).isEmpty();
        assertThat(store.calls).containsExactly("retry " + row.id() + " attempts=1 error=HotelNotFound");
    }

    @Test
    void theFailureThatReachesMaxAttemptsParksTheRowAsFailed() {
        PendingEmail row = queue(EmailKind.CONFIRMED, "CONFIRMED", 7);
        sendFailure = new EmailDeliveryException("MailSendException");

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(0, 0, 0, 1, Stop.DRAINED));
        assertThat(store.calls).containsExactly("failed " + row.id() + " attempts=8 error=MailSendException");
        assertThat(outcomes).containsExactly("CONFIRMED:failed");
    }

    @Test
    void aRunHandlesAtMostBatchSizeRows() {
        batchSize = 2;
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(2, 0, 0, 0, Stop.BATCH));
        assertThat(store.due).hasSize(1);
    }

    @Test
    void aRunStopsStartingSendsOnceItsBudgetIsSpent() {
        runBudget = Duration.ofSeconds(30);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        MailSenderPort slow = email -> {
            sent.add(email);
            nanos.addAndGet(Duration.ofSeconds(31).toNanos());
        };
        var properties = new NotificationProperties(
                "no-reply@nuzul.local",
                Duration.ofSeconds(5),
                batchSize,
                maxAttempts,
                runBudget,
                Duration.ofDays(7),
                "0 45 3 * * *");
        var service = new SendGuestEmailsService(
                store,
                contacts,
                hotels,
                renderer,
                slow,
                metrics,
                TransactionOperations.withoutTransaction(),
                Clock.fixed(NOW, ZoneOffset.UTC),
                properties,
                nanos::get);

        SendResult result = service.sendDue();

        assertThat(result).isEqualTo(new SendResult(1, 0, 0, 0, Stop.BUDGET));
        assertThat(store.due).hasSize(1);
    }

    @Test
    void oneRunHandlesEveryOutcomeAndCountsEach() {
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CANCELLED, "CONFIRMED", 0);

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(1, 1, 0, 0, Stop.DRAINED));
        assertThat(outcomes).containsExactly("CONFIRMED:sent", "CANCELLED:skipped");
    }

    @Test
    void theGuestsNameAndEmailNeverReachTheLogOrTheStoredError() {
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CANCELLED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 7);
        service().sendDue();
        sendFailure = new EmailDeliveryException("MailSendException");
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 7);
        service().sendDue();

        assertThat(logLines())
                .isNotEmpty()
                .allSatisfy(line -> assertThat(line).doesNotContain(GUEST_NAME).doesNotContain(GUEST_EMAIL));
        assertThat(store.calls)
                .allSatisfy(call -> assertThat(call).doesNotContain(GUEST_NAME).doesNotContain(GUEST_EMAIL));
    }

    @Test
    void theOutgoingEmailMasksTheRecipientInItsToString() {
        var email = new OutgoingEmail("<id@nuzul>", GUEST_EMAIL, new RenderedEmail("s", "t", "h"));

        assertThat(email.toString()).doesNotContain(GUEST_EMAIL).contains("<id@nuzul>");
    }

    @Test
    void theEmailContentMasksTheGuestNameInItsToString() {
        var content = new EmailContent(
                UUID.randomUUID(),
                GUEST_NAME,
                "Riad Atlas",
                "Marrakech",
                LocalDate.of(2026, 12, 1),
                LocalDate.of(2026, 12, 2),
                1,
                1,
                BigDecimal.TEN);

        assertThat(content.toString()).doesNotContain(GUEST_NAME).contains("Riad Atlas");
    }

    private SendGuestEmailsService serviceSendingWith(MailSenderPort sender) {
        var properties = new NotificationProperties(
                "no-reply@nuzul.local",
                Duration.ofSeconds(5),
                batchSize,
                maxAttempts,
                runBudget,
                Duration.ofDays(7),
                "0 45 3 * * *");
        return new SendGuestEmailsService(
                store,
                contacts,
                hotels,
                renderer,
                sender,
                metrics,
                TransactionOperations.withoutTransaction(),
                Clock.fixed(NOW, ZoneOffset.UTC),
                properties,
                nanos::get);
    }

    @Test
    void anUnexpectedFailureCountsAnAttemptInASecondTransactionAndTheRunCarriesOn() {
        PendingEmail poison = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        PendingEmail next = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        MailSenderPort failsOnce = email -> {
            if (email.messageId().contains(poison.eventId().toString())) {
                throw new IllegalStateException("bug quoting " + GUEST_EMAIL);
            }
            sent.add(email);
        };

        SendResult result = serviceSendingWith(failsOnce).sendDue();

        assertThat(result).isEqualTo(new SendResult(1, 0, 1, 0, Stop.DRAINED));
        assertThat(store.calls)
                .containsExactly(
                        "lock " + poison.id(),
                        "retry " + poison.id() + " attempts=1 error=IllegalStateException",
                        "sent " + next.id() + " at " + NOW);
        assertThat(store.retryAt).isEqualTo(NOW.plusSeconds(30));
        assertThat(outcomes).containsExactly("CONFIRMED:retry", "CONFIRMED:sent");
        assertThat(logLines()).allSatisfy(line -> assertThat(line).doesNotContain(GUEST_EMAIL));
    }

    @Test
    void anUnexpectedFailureAtMaxAttemptsParksThePoisonRow() {
        PendingEmail poison = queue(EmailKind.CONFIRMED, "CONFIRMED", 7);

        serviceSendingWith(email -> {
                    throw new IllegalStateException("bug");
                })
                .sendDue();

        assertThat(store.calls)
                .containsExactly(
                        "lock " + poison.id(), "failed " + poison.id() + " attempts=8 error=IllegalStateException");
    }

    @Test
    void anUnexpectedLookupFailureCountsAnAttemptToo() {
        PendingEmail poison = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        ReservationContacts broken = id -> {
            throw new IllegalArgumentException("unknown status");
        };
        var properties = new NotificationProperties(
                "no-reply@nuzul.local",
                Duration.ofSeconds(5),
                batchSize,
                maxAttempts,
                runBudget,
                Duration.ofDays(7),
                "0 45 3 * * *");
        var service = new SendGuestEmailsService(
                store,
                broken,
                hotels,
                renderer,
                mail,
                metrics,
                TransactionOperations.withoutTransaction(),
                Clock.fixed(NOW, ZoneOffset.UTC),
                properties,
                nanos::get);

        service.sendDue();

        assertThat(store.calls)
                .containsExactly(
                        "lock " + poison.id(), "retry " + poison.id() + " attempts=1 error=IllegalArgumentException");
    }

    @Test
    void aRowAnotherRunTookMeanwhileIsLeftAlone() {
        PendingEmail poison = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        store.locked.clear();
        PendingEmail handledElsewhere = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        // An overlapping run already counted an attempt on this one: its attempts no longer match.
        store.locked.put(
                handledElsewhere.id(),
                new PendingEmail(
                        handledElsewhere.id(),
                        handledElsewhere.eventId(),
                        handledElsewhere.reservationId(),
                        handledElsewhere.kind(),
                        1));

        SendResult result = serviceSendingWith(email -> {
                    throw new IllegalStateException("bug");
                })
                .sendDue();

        assertThat(result).isEqualTo(new SendResult(0, 0, 0, 0, Stop.DRAINED));
        assertThat(store.calls).containsExactly("lock " + poison.id(), "lock " + handledElsewhere.id());
        assertThat(outcomes).isEmpty();
    }

    @Test
    void aFailureToMarkASentEmailEndsTheRunWithoutCountingAFailure() {
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        var failure = new IllegalStateException("update failed");
        store.markSentFailure = failure;

        assertThatThrownBy(() -> service().sendDue()).isSameAs(failure);

        assertThat(sent).hasSize(1);
        assertThat(store.calls).isEmpty(); // no lock, retry or failed mark
        assertThat(outcomes).isEmpty();
    }

    @Test
    void aPostgresOutageEndsTheRunWithoutCountingAnAttempt() {
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        var outage = new CannotGetJdbcConnectionException("pool exhausted");

        assertThatThrownBy(() -> serviceSendingWith(email -> {
                            throw outage;
                        })
                        .sendDue())
                .isSameAs(outage);

        assertThat(store.calls).isEmpty();
        assertThat(store.due).hasSize(1);
        assertThat(outcomes).isEmpty();
    }

    @Test
    void aPermanentFailureParksTheRowAtOnce() {
        PendingEmail row = queue(EmailKind.CONFIRMED, "CONFIRMED", 0);
        sendFailure = EmailDeliveryException.permanent(new jakarta.mail.internet.AddressException("bad"));

        SendResult result = service().sendDue();

        assertThat(result).isEqualTo(new SendResult(0, 0, 0, 1, Stop.DRAINED));
        assertThat(store.calls).containsExactly("failed " + row.id() + " attempts=1 error=AddressException");
        assertThat(outcomes).containsExactly("CONFIRMED:failed");
    }
}
