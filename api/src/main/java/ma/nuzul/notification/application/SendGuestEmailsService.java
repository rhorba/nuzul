package ma.nuzul.notification.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.function.LongSupplier;
import ma.nuzul.catalog.HotelSnapshot;
import ma.nuzul.catalog.HotelSnapshots;
import ma.nuzul.notification.domain.DeliveryPolicy;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.notification.domain.EmailOutcome;
import ma.nuzul.reservation.ReservationContact;
import ma.nuzul.reservation.ReservationContacts;
import ma.nuzul.shared.outbox.ListenerErrorHandlers;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

/**
 * Sends the due guest emails of {@code email_outbox}, soonest due first, at most batch-size per run.
 *
 * <p><b>One short transaction per row.</b> Each row is claimed {@code FOR UPDATE SKIP LOCKED}, sent, and marked in its
 * own transaction, so the only lock held during an SMTP exchange is that row's (one connection, at most the SMTP
 * timeouts long), never a whole batch's. A second run (another replica after the ShedLock lock expired under a slow
 * run) skips the locked row instead of sending it again, and finds it no longer PENDING once the first run commits:
 * while the first run lives, an email is never sent twice. The one duplicate left is a crash, or a lost connection,
 * between the server's acceptance and the commit: the row is still PENDING and is sent again with the same
 * Message-ID ({@code <event-id@nuzul>}), which receivers can dedupe.
 *
 * <p><b>Per row</b>, with the reservation re-read through reservation's published {@link ReservationContacts} (the
 * table holds no PII) and the hotel through catalog's {@link HotelSnapshots}:
 *
 * <ul>
 *   <li>the reservation is gone, or no longer in the status the email announces ({@link EmailKind#isCurrentFor}):
 *       SKIPPED, nothing sent;
 *   <li>sent: SENT with sent_at;
 *   <li>rendering or sending failed ({@link EmailDeliveryException}, or a hotel catalog no longer knows): one more
 *       attempt, the failure's type in last_error, due again after {@link DeliveryPolicy#backoff}; FAILED once the
 *       attempts reach max-attempts. A permanent failure (an address the message cannot take) is FAILED at once;
 *   <li>any other exception from the lookups, the rendering or the send (a bug, an unchecked mail error) counts as a
 *       failure too, so a poison row reaches FAILED instead of heading the queue forever. Its transaction may be
 *       unusable (a failed statement aborts a Postgres transaction), so it is rolled back and the failure is recorded
 *       in a second short transaction that locks the row again; the run then carries on with the next row.
 * </ul>
 *
 * A Postgres outage ({@link ListenerErrorHandlers#databaseOutageCause}) is not the row's fault: it rolls the row's
 * transaction back without counting an attempt and ends the run; the next run tries the row again. So does any
 * exception from the claim or the marks themselves.
 *
 * <p>A run starts no new row once its run budget is spent; the job checks that the budget plus one send's SMTP
 * timeouts fit inside its lock. Logs name the event and reservation ids only, never the guest.
 */
@Service
class SendGuestEmailsService implements SendGuestEmailsUseCase {

    static final String HOTEL_NOT_FOUND = "HotelNotFound";

    private static final Logger log = LoggerFactory.getLogger(SendGuestEmailsService.class);

    private final EmailOutboxStore store;
    private final ReservationContacts reservations;
    private final HotelSnapshots hotels;
    private final EmailRenderer renderer;
    private final MailSenderPort mail;
    private final EmailOutcomes outcomes;
    private final TransactionOperations transaction;
    private final Clock clock;
    private final DeliveryPolicy policy;
    private final int batchSize;
    private final Duration runBudget;
    private final LongSupplier nanoTime;

    @Autowired
    SendGuestEmailsService(
            EmailOutboxStore store,
            ReservationContacts reservations,
            HotelSnapshots hotels,
            EmailRenderer renderer,
            MailSenderPort mail,
            EmailOutcomes outcomes,
            TransactionOperations transaction,
            Clock clock,
            NotificationProperties properties) {
        this(store, reservations, hotels, renderer, mail, outcomes, transaction, clock, properties, System::nanoTime);
    }

    SendGuestEmailsService(
            EmailOutboxStore store,
            ReservationContacts reservations,
            HotelSnapshots hotels,
            EmailRenderer renderer,
            MailSenderPort mail,
            EmailOutcomes outcomes,
            TransactionOperations transaction,
            Clock clock,
            NotificationProperties properties,
            LongSupplier nanoTime) {
        this.store = store;
        this.reservations = reservations;
        this.hotels = hotels;
        this.renderer = renderer;
        this.mail = mail;
        this.outcomes = outcomes;
        this.transaction = transaction;
        this.clock = clock;
        this.policy = new DeliveryPolicy(properties.maxAttempts());
        this.batchSize = properties.batchSize();
        this.runBudget = properties.runBudget();
        this.nanoTime = nanoTime;
    }

    /** One row's result, returned from its transaction so it is counted only once committed. */
    private record Handled(EmailKind kind, EmailOutcome outcome) {}

    /**
     * An unexpected failure of one row's lookup, rendering or send: thrown out of the row's transaction so it rolls
     * back, then recorded in a transaction of its own. Carries the failure's class name only (no message, no cause).
     */
    private static final class UnexpectedRowFailure extends RuntimeException {

        private final transient PendingEmail row;
        private final String errorType;

        UnexpectedRowFailure(PendingEmail row, String errorType) {
            super(errorType, null, false, false);
            this.row = row;
            this.errorType = errorType;
        }
    }

    @Override
    public SendResult sendDue() {
        long start = nanoTime.getAsLong();
        int[] counts = new int[EmailOutcome.values().length];
        Stop stop = Stop.BATCH;
        for (int handled = 0; handled < batchSize; handled++) {
            if (nanoTime.getAsLong() - start >= runBudget.toNanos()) {
                log.info(
                        "Guest email run budget {} spent after {} email(s); the next run continues",
                        runBudget,
                        handled);
                stop = Stop.BUDGET;
                break;
            }
            Handled row;
            try {
                row = transaction.execute(status -> handleNext());
            } catch (UnexpectedRowFailure failure) {
                row = transaction.execute(status -> recordUnexpected(failure));
                if (row == null) {
                    continue; // another run took the row meanwhile
                }
            }
            if (row == null) {
                stop = Stop.DRAINED;
                break;
            }
            counts[row.outcome().ordinal()]++;
            outcomes.record(row.kind(), row.outcome());
        }
        var result = new SendResult(
                counts[EmailOutcome.SENT.ordinal()],
                counts[EmailOutcome.SKIPPED.ordinal()],
                counts[EmailOutcome.RETRY.ordinal()],
                counts[EmailOutcome.FAILED.ordinal()],
                stop);
        if (result.sent() + result.skipped() + result.retried() + result.failed() > 0) {
            log.info(
                    "Guest emails: {} sent, {} skipped, {} to retry, {} failed",
                    result.sent(),
                    result.skipped(),
                    result.retried(),
                    result.failed());
        }
        return result;
    }

    /** Claims, handles and marks the next due row, in the caller's transaction; null when none is due. */
    private @Nullable Handled handleNext() {
        Instant now = clock.instant();
        Optional<PendingEmail> claimed = store.claimNextDue(now);
        if (claimed.isEmpty()) {
            return null;
        }
        PendingEmail row = claimed.get();
        Optional<ReservationContact> reservation;
        try {
            reservation = reservations.find(row.reservationId());
        } catch (RuntimeException e) {
            throw unexpected(row, e);
        }
        if (reservation.isEmpty() || !row.kind().isCurrentFor(reservation.get().status())) {
            store.markSkipped(row.id());
            log.info(
                    "Skipped {} email {} for reservation {}: the reservation is now {}",
                    row.kind(),
                    row.eventId(),
                    row.reservationId(),
                    reservation.map(ReservationContact::status).orElse("gone"));
            return new Handled(row.kind(), EmailOutcome.SKIPPED);
        }
        try {
            send(row, reservation.get());
        } catch (EmailDeliveryException e) {
            return new Handled(row.kind(), recordFailure(row, e.errorType(), e.permanent(), now));
        } catch (RuntimeException e) {
            throw unexpected(row, e);
        }
        store.markSent(row.id(), clock.instant());
        return new Handled(row.kind(), EmailOutcome.SENT);
    }

    private void send(PendingEmail row, ReservationContact reservation) {
        HotelSnapshot hotel =
                hotels.find(reservation.hotelId()).orElseThrow(() -> new EmailDeliveryException(HOTEL_NOT_FOUND));
        var content = new EmailContent(
                reservation.reservationId(),
                reservation.guestName(),
                hotel.name(),
                hotel.city(),
                reservation.checkIn(),
                reservation.checkOut(),
                ChronoUnit.DAYS.between(reservation.checkIn(), reservation.checkOut()),
                reservation.rooms(),
                reservation.totalMad());
        RenderedEmail rendered = renderer.render(row.kind(), content);
        mail.send(new OutgoingEmail(messageId(row), reservation.guestEmail(), rendered));
    }

    /** A Postgres outage as it is (ends the run, no attempt counted); anything else as a failure of the row. */
    private static RuntimeException unexpected(PendingEmail row, RuntimeException e) {
        if (ListenerErrorHandlers.databaseOutageCause(e) != null) {
            return e;
        }
        return new UnexpectedRowFailure(row, e.getClass().getSimpleName());
    }

    /** Locks the rolled-back row again and records the failure; null when the row is no longer this run's. */
    private @Nullable Handled recordUnexpected(UnexpectedRowFailure failure) {
        Optional<PendingEmail> row = store.lockPending(failure.row.id());
        if (row.isEmpty()) {
            return null;
        }
        log.error(
                "{} email {} for reservation {} failed unexpectedly: {}",
                failure.row.kind(),
                failure.row.eventId(),
                failure.row.reservationId(),
                failure.errorType);
        return new Handled(row.get().kind(), recordFailure(row.get(), failure.errorType, false, clock.instant()));
    }

    private EmailOutcome recordFailure(PendingEmail row, String errorType, boolean permanent, Instant now) {
        int attempts = row.attempts() + 1;
        if (permanent || policy.parks(attempts)) {
            store.markFailed(row.id(), attempts, errorType);
            log.error(
                    "{} email {} for reservation {} parked as FAILED after {} attempt(s): {}",
                    row.kind(),
                    row.eventId(),
                    row.reservationId(),
                    attempts,
                    errorType);
            return EmailOutcome.FAILED;
        }
        Instant next = now.plus(DeliveryPolicy.backoff(attempts));
        store.markRetry(row.id(), attempts, errorType, next);
        log.warn(
                "{} email {} for reservation {} failed (attempt {} of {}): {}; retrying at {}",
                row.kind(),
                row.eventId(),
                row.reservationId(),
                attempts,
                policy.maxAttempts(),
                errorType,
                next);
        return EmailOutcome.RETRY;
    }

    /** Deterministic per event, so a resend after a crash carries the same Message-ID. */
    static String messageId(PendingEmail row) {
        return "<" + row.eventId() + "@nuzul>";
    }
}
