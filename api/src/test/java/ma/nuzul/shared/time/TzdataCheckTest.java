package ma.nuzul.shared.time;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.zone.ZoneRules;
import java.time.zone.ZoneRulesException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/** Rules are supplied by the test, never read from this JVM's tzdata, so the result is the same on every JDK. */
@ExtendWith(OutputCaptureExtension.class)
class TzdataCheckTest {

    private static final ZoneId CASABLANCA = ZoneId.of("Africa/Casablanca");

    @Test
    void currentDataPassesQuietly(CapturedOutput output) {
        var check = new TzdataCheck(CASABLANCA, id -> ZoneRules.of(ZoneOffset.UTC), () -> "2026f");

        assertThat(check.check()).isTrue();
        assertThat(output).contains("JVM tzdata 2026f").doesNotContain("predates 2026c");
    }

    @Test
    void staleDataWarns(CapturedOutput output) {
        var check = new TzdataCheck(CASABLANCA, id -> ZoneRules.of(ZoneOffset.ofHours(1)), () -> "2026a");

        assertThat(check.check()).isFalse();
        assertThat(output)
                .contains("WARN")
                .contains("JVM tzdata 2026a predates 2026c")
                .contains("+01:00")
                .contains("Update the JDK");
    }

    @Test
    void otherZonesOnlyLogTheVersion(CapturedOutput output) {
        var check = new TzdataCheck(
                ZoneId.of("Europe/Paris"),
                id -> {
                    throw new AssertionError("rules must not be probed for another zone");
                },
                () -> "2026a");

        assertThat(check.check()).isTrue();
        assertThat(output).contains("Time zone Europe/Paris").doesNotContain("predates");
    }

    @Test
    void lookupFailureNeverStopsStartup(CapturedOutput output) {
        var check = new TzdataCheck(
                CASABLANCA,
                id -> {
                    throw new ZoneRulesException("Unknown time-zone ID: " + id);
                },
                () -> "2026a");

        assertThat(check.check()).isTrue();
        assertThat(output).contains("Could not check the JVM tzdata").contains("Unknown time-zone ID");
    }

    @Test
    void defaultConstructorReadsThisJvm() {
        boolean jvmIsCurrent = ZoneOffset.UTC.equals(CASABLANCA.getRules().getOffset(TzdataCheck.PROBE));

        assertThat(new TzdataCheck(CASABLANCA).check()).isEqualTo(jvmIsCurrent);
    }
}
