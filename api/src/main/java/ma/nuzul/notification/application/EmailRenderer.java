package ma.nuzul.notification.application;

import ma.nuzul.notification.domain.EmailKind;

/** Out-port: turns an email's content into its subject, text and HTML (bilingual: French first, then English). */
public interface EmailRenderer {

    /** @throws EmailDeliveryException when the templates cannot be rendered */
    RenderedEmail render(EmailKind kind, EmailContent content);
}
