package ma.nuzul.shared.logging;

import ch.qos.logback.classic.pattern.MessageConverter;
import ch.qos.logback.classic.spi.ILoggingEvent;

/** Logback's {@code %m}/{@code %msg}/{@code %message} with email addresses masked (see logback-spring.xml). */
public class EmailMaskingMessageConverter extends MessageConverter {

    @Override
    public String convert(ILoggingEvent event) {
        return EmailMasker.mask(super.convert(event));
    }
}
