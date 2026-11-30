package ma.nuzul.notification.adapter.out.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import ma.nuzul.notification.application.EmailDeliveryException;
import ma.nuzul.notification.application.OutgoingEmail;
import ma.nuzul.notification.application.RenderedEmail;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

/** Story 3.4: the MIME message the sender hands to SMTP, and how its failures are reported. */
class SmtpMailSenderTest {

    private static final String GUEST = "yasmine.secret@example.ma";

    private final JavaMailSender javaMail = mock(JavaMailSender.class);
    private final SmtpMailSender sender = new SmtpMailSender(javaMail, "no-reply@nuzul.local");

    {
        when(javaMail.createMimeMessage()).thenAnswer(i -> new MimeMessage(Session.getInstance(new Properties())));
    }

    private static OutgoingEmail email(String to) {
        return new OutgoingEmail(
                "<0b6c5e2a-1111-4222-8333-944455556666@nuzul>",
                to,
                new RenderedEmail("Réservation confirmée / Reservation confirmed — Riad", "plain body", "<p>html</p>"));
    }

    private MimeMessage sent() {
        ArgumentCaptor<MimeMessage> message = ArgumentCaptor.forClass(MimeMessage.class);
        verify(javaMail).send(message.capture());
        return message.getValue();
    }

    @Test
    void sendsAMultipartAlternativeWithTheTextAndHtmlPartsAndTheFixedMessageId() throws Exception {
        sender.send(email(GUEST));

        MimeMessage message = sent();
        assertThat(message.getHeader("Message-ID", null)).isEqualTo("<0b6c5e2a-1111-4222-8333-944455556666@nuzul>");
        assertThat(message.getFrom()).containsExactly(new InternetAddress("no-reply@nuzul.local"));
        assertThat(message.getAllRecipients()).containsExactly(new InternetAddress(GUEST));
        assertThat(message.getSubject()).isEqualTo("Réservation confirmée / Reservation confirmed — Riad");

        message.saveChanges();
        List<String> types = new ArrayList<>();
        List<Object> bodies = new ArrayList<>();
        collect(message, types, bodies);
        // The root itself is multipart/alternative, holding exactly the text part then the HTML part: no wrappers.
        assertThat(types).hasSize(3);
        assertThat(types.get(0)).startsWith("multipart/alternative");
        assertThat(types.get(1)).startsWith("text/plain").contains("UTF-8");
        assertThat(types.get(2)).startsWith("text/html").contains("UTF-8");
        assertThat(bodies).containsExactly("plain body", "<p>html</p>");
    }

    private static void collect(Part part, List<String> types, List<Object> bodies) throws Exception {
        types.add(part.getContentType());
        Object content = part.getContent();
        if (content instanceof Multipart multipart) {
            for (int i = 0; i < multipart.getCount(); i++) {
                collect(multipart.getBodyPart(i), types, bodies);
            }
        } else {
            bodies.add(content);
        }
    }

    @Test
    void anSmtpFailureIsReportedByItsTypeOnly() {
        doThrow(new MailSendException("Failed messages: 550 " + GUEST + " unknown"))
                .when(javaMail)
                .send(any(MimeMessage.class));

        assertThatThrownBy(() -> sender.send(email(GUEST))).isInstanceOfSatisfying(EmailDeliveryException.class, e -> {
            assertThat(e.errorType()).isEqualTo("MailSendException");
            assertThat(e.permanent()).isFalse();
            assertThat(e.getMessage()).doesNotContain(GUEST);
            assertThat(e.getCause()).isNull();
        });
    }

    @Test
    void anAddressTheMessageCannotTakeIsAPermanentFailureReportedByItsTypeOnly() {
        assertThatThrownBy(() -> sender.send(email("not an address <<")))
                .isInstanceOfSatisfying(EmailDeliveryException.class, e -> {
                    assertThat(e.errorType()).isEqualTo("AddressException");
                    assertThat(e.permanent()).isTrue();
                    assertThat(e.getMessage()).doesNotContain("not an address");
                });
        verify(javaMail, never()).send(any(MimeMessage.class));
    }

    @Test
    void aFromAddressThatDoesNotParseFailsAtConstruction() {
        assertThatThrownBy(() -> new SmtpMailSender(javaMail, "not an address <<"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("app.notification.from");
    }
}
