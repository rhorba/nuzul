package ma.nuzul.notification.application;

/**
 * A guest email ready for SMTP. {@link #toString()} masks the recipient.
 *
 * @param messageId the Message-ID header, angle brackets included; derived from the event id, so a resend of the same
 *     row carries the same id and receivers can dedupe it
 */
public record OutgoingEmail(String messageId, String to, RenderedEmail content) {

    @Override
    public String toString() {
        return "OutgoingEmail[messageId=" + messageId + ", to=***, subject=" + content.subject() + "]";
    }
}
