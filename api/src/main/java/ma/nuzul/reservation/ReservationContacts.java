package ma.nuzul.reservation;

import java.util.Optional;
import java.util.UUID;

/**
 * Reservation's published API for the notifier (story 3.4): the email sender reads the guest's contact and the stay
 * here when it sends, so neither Kafka nor {@code email_outbox} ever carries the guest's name or email.
 */
public interface ReservationContacts {

    /** The reservation's current state and guest contact, whatever its status; empty when unknown. */
    Optional<ReservationContact> find(UUID reservationId);
}
