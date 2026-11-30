package ma.nuzul.shared.logging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/** Security §5: an email address that reaches a log line keeps its first character and domain only. */
class EmailMaskerTest {

    @Test
    void masksAPlainAddress() {
        assertThat(EmailMasker.mask("guest jane.doe@example.com")).isEqualTo("guest j***@example.com");
    }

    @Test
    void masksEveryAddressInTheText() {
        assertThat(EmailMasker.mask("from a@x.ma to bob.smith+tag@mail.example.co.uk, cc <c_d@y.org>."))
                .isEqualTo("from a***@x.ma to b***@mail.example.co.uk, cc <c***@y.org>.");
    }

    @Test
    void masksNonAsciiAddresses() {
        assertThat(EmailMasker.mask("ضيف@مثال.مغرب")).isEqualTo("ض***@مثال.مغرب");
    }

    @Test
    void textWithoutAnAtSignIsReturnedAsIs() {
        var text = "no address here, just a hold for 2 nights";

        assertThat(EmailMasker.mask(text)).isSameAs(text);
    }

    @Test
    void leavesAtSignsThatAreNotAddressesAlone() {
        var text = "@Transactional on java.base@21.0.1 and user@localhost";

        assertThat(EmailMasker.mask(text)).isEqualTo(text);
    }

    @Test
    void maskingIsIdempotent() {
        var once = EmailMasker.mask("jane.doe@example.com");

        assertThat(EmailMasker.mask(once)).isEqualTo(once);
    }

    @Test
    void nullAndEmptyAreReturnedAsIs() {
        assertThat(EmailMasker.mask(null)).isNull();
        assertThat(EmailMasker.mask("")).isEmpty();
    }

    @Test
    void masksTheWholeLocalPartIncludingRfcSpecialCharacters() {
        assertThat(EmailMasker.mask("a&b@example.com and x!#$%'*+/=?^_`{|}~y@example.com"))
                .isEqualTo("a***@example.com and x***@example.com");
    }

    @Test
    void masksAddressesUnderAPunycodeTld() {
        assertThat(EmailMasker.mask("user@example.xn--mgbc0a9azcg and USER@Example.XN--MGBC0A9AZCG"))
                .isEqualTo("u***@example.xn--mgbc0a9azcg and U***@Example.XN--MGBC0A9AZCG");
    }

    @Test
    void addressesWithManySubdomainsAreStillMasked() {
        assertThat(EmailMasker.mask("jane@a.b.c.d.e.f.g.example.com")).isEqualTo("j***@a.b.c.d.e.f.g.example.com");
    }

    @Test
    void adversarialInputsFinishFastWithoutOverflowingEvenOnASmallStack() throws Throwable {
        var longDotted = "x@" + "b.".repeat(5000) + "1";
        var hugeLocalPart = "a".repeat(1_000_000) + "@example.com";
        var hugeLocalNoDomain = "a".repeat(1_000_000) + "@";
        var manyAts = "a@".repeat(200_000) + "b.com";
        var dottedRuns = ("x@" + "b.".repeat(2000) + " ").repeat(50);

        for (var input : new String[] {longDotted, hugeLocalPart, hugeLocalNoDomain, manyAts, dottedRuns}) {
            assertTimeoutPreemptively(
                    Duration.ofSeconds(2),
                    () -> assertThat(maskOnSmallStack(input)).isNotEqualTo(EmailMasker.WITHHELD));
        }
        assertThat(maskOnSmallStack(hugeLocalPart)).isEqualTo("a***@example.com");
    }

    @Test
    void whenMatchingBlowsUpThePlaceholderIsReturnedNeverTheOriginalText() throws Throwable {
        // An unbounded group repetition (the shape fixed in EMAIL) recurses once per label and overflows a small stack.
        var recursive = Pattern.compile("([a-z]++)@([a-z]++(?:\\.[a-z0-9]++)*\\.[a-z]{2,}+)");
        var input = "secret@" + "b.".repeat(50_000) + "1";

        var result = new AtomicReference<String>();
        var thread = new Thread(null, () -> result.set(EmailMasker.mask(input, recursive)), "small", 256 * 1024);
        thread.start();
        thread.join();

        assertThat(result.get()).isEqualTo(EmailMasker.WITHHELD);
    }

    /** Runs mask() on a 256 KiB-stack thread; rethrows anything it threw (a StackOverflowError included). */
    private static String maskOnSmallStack(String input) throws Throwable {
        var result = new AtomicReference<String>();
        var failure = new AtomicReference<Throwable>();
        var thread = new Thread(
                null,
                () -> {
                    try {
                        result.set(EmailMasker.mask(input));
                    } catch (Throwable t) {
                        failure.set(t);
                    }
                },
                "small-stack-mask",
                256 * 1024);
        thread.start();
        thread.join();
        if (failure.get() != null) {
            throw failure.get();
        }
        return result.get();
    }
}
