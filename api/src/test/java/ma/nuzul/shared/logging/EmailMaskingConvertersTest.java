package ma.nuzul.shared.logging;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.pattern.ThrowableHandlingConverter;
import ch.qos.logback.classic.spi.LoggingEvent;
import org.junit.jupiter.api.Test;

/** The %m and %wEx / %wex replacements mask addresses in the message and the whole rendered exception chain. */
class EmailMaskingConvertersTest {

    private final LoggerContext context = new LoggerContext();

    @Test
    void messageConverterMasksTheFormattedMessage() {
        var converter = new EmailMaskingMessageConverter();
        converter.setContext(context);
        converter.start();

        var rendered = converter.convert(event("guest {} and {}", null, "jane.doe@example.com", "x@y.ma"));

        assertThat(rendered).isEqualTo("guest j***@example.com and x***@y.ma");
    }

    @Test
    void messageConverterLeavesTextWithoutAddressesUntouched() {
        var converter = new EmailMaskingMessageConverter();
        converter.setContext(context);
        converter.start();

        assertThat(converter.convert(event("held {} nights", null, 3))).isEqualTo("held 3 nights");
    }

    @Test
    void extendedThrowableConverterMasksTheWholeChainAndKeepsBootsWhitespace() {
        assertMasksChain(new EmailMaskingExtendedWhitespaceThrowableProxyConverter());
    }

    @Test
    void throwableConverterMasksTheWholeChainAndKeepsBootsWhitespace() {
        assertMasksChain(new EmailMaskingWhitespaceThrowableProxyConverter());
    }

    private void assertMasksChain(ThrowableHandlingConverter converter) {
        converter.setContext(context);
        converter.start();
        var cause = new IllegalArgumentException("bad recipient guest@example.com");
        var ex = new IllegalStateException("send to jane.doe@example.com failed", cause);

        var rendered = converter.convert(event("x", ex));

        assertThat(rendered)
                .startsWith(System.lineSeparator())
                .contains("java.lang.IllegalStateException: send to j***@example.com failed")
                .contains("Caused by: java.lang.IllegalArgumentException: bad recipient g***@example.com")
                .doesNotContain("jane.doe@example.com")
                .doesNotContain("guest@example.com");
    }

    private LoggingEvent event(String message, Throwable throwable, Object... args) {
        var logger = context.getLogger("test");
        return new LoggingEvent(getClass().getName(), logger, Level.INFO, message, throwable, args);
    }
}
