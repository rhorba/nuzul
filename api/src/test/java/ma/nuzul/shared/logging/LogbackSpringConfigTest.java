package ma.nuzul.shared.logging;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.joran.JoranConfigurator;
import ch.qos.logback.classic.util.LogbackMDCAdapter;
import ch.qos.logback.core.status.Status;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/**
 * End to end through the real logback-spring.xml, in a private LoggerContext (the JVM-wide one other tests use is left
 * alone): a logged address is masked on the console, and in the file when Boot's file appender is on (LOG_FILE set).
 */
@ExtendWith(OutputCaptureExtension.class)
class LogbackSpringConfigTest {

    private final LoggerContext context = new LoggerContext();

    @BeforeEach
    void mdc() {
        context.setMDCAdapter(new LogbackMDCAdapter());
    }

    @AfterEach
    void stop() {
        context.stop();
        System.clearProperty("LOG_FILE");
    }

    @Test
    void consoleMasksAddressesInTheMessageAndTheStackTrace(CapturedOutput output) throws Exception {
        configure();

        context.getLogger("ma.nuzul.test").info("guest {}", "jane.doe@example.com");
        context.getLogger("ma.nuzul.test")
                .error("send failed", new IllegalStateException("x", new RuntimeException("to guest@example.com")));

        assertNoWarningsOrErrors();
        assertThat(output.getOut())
                .contains("guest j***@example.com")
                .contains("Caused by: java.lang.RuntimeException: to g***@example.com")
                .doesNotContain("jane.doe@example.com")
                .doesNotContain("guest@example.com");
        assertThat(context.getLogger("ROOT").getAppender("FILE")).isNull();
    }

    @Test
    void fileAppenderIsAddedWhenLogFileIsAContextPropertyAndMasksToo(@TempDir Path dir) throws Exception {
        var file = dir.resolve("nuzul.log");
        context.putProperty("LOG_FILE", file.toString());

        assertFileIsMasked(file);
    }

    @Test
    void fileAppenderIsAddedWhenLogFileIsASystemPropertyAndMasksToo(@TempDir Path dir) throws Exception {
        var file = dir.resolve("nuzul.log");
        System.setProperty("LOG_FILE", file.toString());

        assertFileIsMasked(file);
    }

    private void assertFileIsMasked(Path file) throws Exception {
        configure();

        context.getLogger("ma.nuzul.test").info("guest {}", "jane.doe@example.com");
        assertNoWarningsOrErrors();
        context.stop();

        assertThat(Files.readString(file, StandardCharsets.UTF_8))
                .contains("guest j***@example.com")
                .doesNotContain("jane.doe@example.com");
    }

    private void configure() throws Exception {
        var configurator = new JoranConfigurator();
        configurator.setContext(context);
        configurator.doConfigure(getClass().getResource("/logback-spring.xml"));
    }

    private void assertNoWarningsOrErrors() {
        assertThat(context.getStatusManager().getCopyOfStatusList())
                .noneMatch(status -> status.getLevel() >= Status.WARN);
    }
}
