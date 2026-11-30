package ma.nuzul.notification.application;

/** Out-port: hands one email to the SMTP server and returns once the server has accepted it. */
public interface MailSenderPort {

    /** @throws EmailDeliveryException when the server is unreachable, refuses the message, or times out */
    void send(OutgoingEmail email);
}
