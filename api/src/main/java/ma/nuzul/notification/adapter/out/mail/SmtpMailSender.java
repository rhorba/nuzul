package ma.nuzul.notification.adapter.out.mail;

import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.nio.charset.StandardCharsets;
import ma.nuzul.notification.application.EmailDeliveryException;
import ma.nuzul.notification.application.MailSenderPort;
import ma.nuzul.notification.application.NotificationProperties;
import ma.nuzul.notification.application.OutgoingEmail;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/**
 * Sends a guest email through Boot's {@link JavaMailSender} ({@code spring.mail.*}) as a top-level
 * {@code multipart/alternative} message: the plain-text part first and the HTML part last (clients show the last part
 * they can display), both UTF-8, with no mixed or related wrapper (there are no attachments or inline images). From is
 * {@code app.notification.from}; the Message-ID is the given one (Spring's sender keeps a Message-ID set before the
 * send instead of generating one).
 *
 * <p>A failure is reported as an {@link EmailDeliveryException} carrying its class name only: an SMTP reply or an
 * address parser's message can quote the guest's address, so neither the message nor the cause travels further. A
 * recipient address that does not parse ({@link AddressException}) is permanent, since no retry can fix it; every
 * other failure is worth retrying. The From address is parsed once, at startup: a bad {@code app.notification.from}
 * fails the boot instead of parking every email as a bad recipient.
 */
@Component
class SmtpMailSender implements MailSenderPort {

    static final String MESSAGE_ID = "Message-ID";

    private static final String UTF_8 = StandardCharsets.UTF_8.name();

    private final JavaMailSender javaMail;
    private final InternetAddress from;

    @Autowired
    SmtpMailSender(JavaMailSender javaMail, NotificationProperties properties) {
        this(javaMail, properties.from());
    }

    /** @throws IllegalArgumentException when {@code from} is not an address, so a bad setting fails startup */
    SmtpMailSender(JavaMailSender javaMail, String from) {
        this.javaMail = javaMail;
        try {
            this.from = new InternetAddress(from, true);
        } catch (AddressException e) {
            throw new IllegalArgumentException("app.notification.from is not a valid address: " + from, e);
        }
    }

    @Override
    public void send(OutgoingEmail email) {
        MimeMessage message;
        try {
            message = javaMail.createMimeMessage();
            message.setFrom(from);
            message.setRecipient(Message.RecipientType.TO, new InternetAddress(email.to(), true));
            message.setSubject(email.content().subject(), UTF_8);
            message.setContent(
                    alternative(email.content().text(), email.content().html()));
            message.setHeader(MESSAGE_ID, email.messageId());
        } catch (AddressException e) {
            throw EmailDeliveryException.permanent(e);
        } catch (MessagingException | MailException e) {
            throw EmailDeliveryException.of(e);
        }
        try {
            javaMail.send(message);
        } catch (MailException e) {
            throw EmailDeliveryException.of(e);
        }
    }

    private static MimeMultipart alternative(String text, String html) throws MessagingException {
        var plainPart = new MimeBodyPart();
        plainPart.setText(text, UTF_8, "plain");
        var htmlPart = new MimeBodyPart();
        htmlPart.setText(html, UTF_8, "html");
        var multipart = new MimeMultipart("alternative");
        multipart.addBodyPart(plainPart);
        multipart.addBodyPart(htmlPart);
        return multipart;
    }
}
