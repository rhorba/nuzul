package ma.nuzul.notification.domain;

import java.time.Duration;

/**
 * When a failed guest email is tried again, and when the sender gives up on it. The wait doubles from 30 s up to a
 * 30-minute cap, so a short SMTP blip costs seconds and a long outage is polled twice an hour; with the default 8
 * attempts a row is parked about an hour after its first failure (30 s + 1 + 2 + 4 + 8 + 16 + 30 min).
 *
 * @param maxAttempts failures after which a row is parked as FAILED
 */
public record DeliveryPolicy(int maxAttempts) {

    static final Duration FIRST_RETRY = Duration.ofSeconds(30);
    static final Duration MAX_RETRY = Duration.ofMinutes(30);

    /** 2^6 x 30 s is already past the cap: no larger shift is ever needed (and none can overflow). */
    private static final int MAX_DOUBLINGS = 6;

    public DeliveryPolicy {
        if (maxAttempts < 1) {
            throw new IllegalArgumentException("max-attempts must be at least 1, was " + maxAttempts);
        }
    }

    /**
     * The wait before the next try: min(30 s x 2^(attempts-1), 30 min).
     *
     * @param attempts failures so far, this one included (at least 1)
     */
    public static Duration backoff(int attempts) {
        if (attempts < 1) {
            throw new IllegalArgumentException("attempts must be at least 1, was " + attempts);
        }
        Duration wait = FIRST_RETRY.multipliedBy(1L << Math.min(attempts - 1, MAX_DOUBLINGS));
        return wait.compareTo(MAX_RETRY) > 0 ? MAX_RETRY : wait;
    }

    /** Whether a row that has now failed {@code attempts} times is parked instead of retried. */
    public boolean parks(int attempts) {
        return attempts >= maxAttempts;
    }
}
