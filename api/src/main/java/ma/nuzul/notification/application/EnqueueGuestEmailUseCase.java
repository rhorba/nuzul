package ma.nuzul.notification.application;

import java.util.UUID;

/**
 * In-port: a reservation event arrived; queue the guest email it calls for, if any. Runs inside the consumer's claiming
 * transaction ({@code IdempotentConsumer.handleOnce}), so the row commits with the claim or not at all.
 */
public interface EnqueueGuestEmailUseCase {

    /**
     * @param eventId the event's id, the row's dedup key
     * @param eventType the {@code event-type} header; a hold or an unknown type queues nothing
     * @param reservationId the reservation the email is about (the sender reads the guest's contact from it)
     */
    void enqueue(UUID eventId, String eventType, UUID reservationId);
}
