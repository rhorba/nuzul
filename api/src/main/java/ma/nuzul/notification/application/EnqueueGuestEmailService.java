package ma.nuzul.notification.application;

import java.time.Clock;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.reservation.ReservationEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Maps a reservation event type to the email it calls for and queues it, due now. A hold queues nothing. An event type
 * this version does not know queues nothing either, with a warning naming the type only, so a producer can add event
 * types to the topic before this consumer knows them (the event is still claimed: replaying it later sends nothing).
 */
@Service
class EnqueueGuestEmailService implements EnqueueGuestEmailUseCase {

    static final Map<String, EmailKind> KINDS = Map.of(
            ReservationEvent.CONFIRMED, EmailKind.CONFIRMED,
            ReservationEvent.CANCELLED, EmailKind.CANCELLED,
            ReservationEvent.EXPIRED, EmailKind.EXPIRED);

    private static final Logger log = LoggerFactory.getLogger(EnqueueGuestEmailService.class);

    private final EmailOutboxPort outbox;
    private final Clock clock;

    EnqueueGuestEmailService(EmailOutboxPort outbox, Clock clock) {
        this.outbox = outbox;
        this.clock = clock;
    }

    @Override
    public void enqueue(UUID eventId, String eventType, UUID reservationId) {
        EmailKind kind = KINDS.get(eventType);
        if (kind != null) {
            outbox.enqueue(eventId, reservationId, kind, clock.instant());
        } else if (!ReservationEvent.HELD.equals(eventType)) {
            log.warn("No guest email for reservation event type {}", eventType);
        }
    }
}
