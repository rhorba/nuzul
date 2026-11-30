package ma.nuzul.notification.domain;

import java.util.Locale;

/** What the sender did with one due email; the {@code outcome} tag of {@code notifications_sent_total}. */
public enum EmailOutcome {
    /** Handed to the SMTP server: the row is SENT. */
    SENT,
    /** Stale or orphaned (see {@link EmailKind#isCurrentFor}): the row is SKIPPED and nothing was sent. */
    SKIPPED,
    /** Rendering or sending failed: the row stays PENDING, due again after {@link DeliveryPolicy#backoff}. */
    RETRY,
    /** The failure that reached max-attempts: the row is parked as FAILED for a person to look at. */
    FAILED;

    public String tag() {
        return name().toLowerCase(Locale.ROOT);
    }
}
