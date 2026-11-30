package ma.nuzul.shared.logging;

import ch.qos.logback.classic.spi.IThrowableProxy;
import org.springframework.boot.logging.logback.ExtendedWhitespaceThrowableProxyConverter;

/**
 * Boot's {@code %wEx} (its default exception word: blank line around the trace, packaging data) with email addresses
 * masked in every message of the chain, "Caused by" and suppressed included.
 */
public class EmailMaskingExtendedWhitespaceThrowableProxyConverter extends ExtendedWhitespaceThrowableProxyConverter {

    @Override
    protected String throwableProxyToString(IThrowableProxy tp) {
        return EmailMasker.mask(super.throwableProxyToString(tp));
    }
}
