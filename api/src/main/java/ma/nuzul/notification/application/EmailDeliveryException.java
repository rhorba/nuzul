package ma.nuzul.notification.application;

/**
 * Rendering or sending one guest email failed in a way worth retrying later. It carries the original failure's type
 * only, never its message or cause: an SMTP server's reply can quote the recipient's address, and this type is what
 * goes into {@code email_outbox.last_error} and the log.
 */
public class EmailDeliveryException extends RuntimeException {

    private final String errorType;
    private final boolean permanent;

    /** @param errorType the original failure's simple class name, or a short code such as {@code HotelNotFound} */
    public EmailDeliveryException(String errorType) {
        this(errorType, false);
    }

    private EmailDeliveryException(String errorType, boolean permanent) {
        super(errorType);
        this.errorType = errorType;
        this.permanent = permanent;
    }

    /** Wraps {@code failure} by its simple class name only; worth retrying. */
    public static EmailDeliveryException of(Throwable failure) {
        return new EmailDeliveryException(failure.getClass().getSimpleName(), false);
    }

    /**
     * Wraps {@code failure} by its simple class name only, as a failure no retry can fix (a recipient address the
     * message cannot take): the row is parked as FAILED at once.
     */
    public static EmailDeliveryException permanent(Throwable failure) {
        return new EmailDeliveryException(failure.getClass().getSimpleName(), true);
    }

    public String errorType() {
        return errorType;
    }

    /** Whether retrying cannot help, so the row is parked at once. */
    public boolean permanent() {
        return permanent;
    }
}
