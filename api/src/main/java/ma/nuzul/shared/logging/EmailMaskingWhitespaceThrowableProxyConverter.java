package ma.nuzul.shared.logging;

import ch.qos.logback.classic.spi.IThrowableProxy;
import org.springframework.boot.logging.logback.WhitespaceThrowableProxyConverter;

/**
 * Boot's {@code %wex} (blank line around the trace) with email addresses masked in every message of the chain, "Caused
 * by" and suppressed included.
 */
public class EmailMaskingWhitespaceThrowableProxyConverter extends WhitespaceThrowableProxyConverter {

    @Override
    protected String throwableProxyToString(IThrowableProxy tp) {
        return EmailMasker.mask(super.throwableProxyToString(tp));
    }
}
