package ma.nuzul.notification.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Story 3.4: the sender's retry schedule, parking rule and stale-email rule. */
class DeliveryPolicyTest {

    @ParameterizedTest
    @CsvSource({
        "1, 30",
        "2, 60",
        "3, 120",
        "4, 240",
        "5, 480",
        "6, 960",
        "7, 1800", // 1920 s capped at 30 min
        "8, 1800",
        "40, 1800", // no overflow however high the count
        "2147483647, 1800"
    })
    void backoffDoublesFromThirtySecondsAndIsCappedAtThirtyMinutes(int attempts, long seconds) {
        assertThat(DeliveryPolicy.backoff(attempts)).isEqualTo(Duration.ofSeconds(seconds));
    }

    @Test
    void backoffNeedsAtLeastOneAttempt() {
        assertThatThrownBy(() -> DeliveryPolicy.backoff(0)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void aRowIsParkedOnceItsAttemptsReachMaxAttempts() {
        var policy = new DeliveryPolicy(8);

        assertThat(policy.parks(7)).isFalse();
        assertThat(policy.parks(8)).isTrue();
        assertThat(policy.parks(9)).isTrue();
    }

    @Test
    void maxAttemptsMustBePositive() {
        assertThatThrownBy(() -> new DeliveryPolicy(0)).isInstanceOf(IllegalArgumentException.class);
    }

    @ParameterizedTest
    @CsvSource({
        "CONFIRMED, CONFIRMED, true",
        "CANCELLED, CANCELLED, true",
        "EXPIRED, EXPIRED, true",
        // A confirmation queued before a cancellation is stale once the reservation is cancelled.
        "CONFIRMED, CANCELLED, false",
        "CANCELLED, CONFIRMED, false",
        "EXPIRED, CONFIRMED, false",
        "CONFIRMED, HELD, false",
        "CONFIRMED, confirmed, false"
    })
    void anEmailIsCurrentOnlyWhileTheReservationIsInTheStatusItAnnounces(
            EmailKind kind, String reservationStatus, boolean current) {
        assertThat(kind.isCurrentFor(reservationStatus)).isEqualTo(current);
    }

    @Test
    void anOutcomeIsTaggedInLowerCase() {
        assertThat(EmailOutcome.SENT.tag()).isEqualTo("sent");
        assertThat(EmailOutcome.SKIPPED.tag()).isEqualTo("skipped");
        assertThat(EmailOutcome.RETRY.tag()).isEqualTo("retry");
        assertThat(EmailOutcome.FAILED.tag()).isEqualTo("failed");
    }
}
