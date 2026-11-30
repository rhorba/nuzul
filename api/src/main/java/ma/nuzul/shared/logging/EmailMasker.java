package ma.nuzul.shared.logging;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Masks email addresses in log text (security §5: PII stays in Postgres, never in logs). Defence in depth: code should
 * not log addresses at all; this catches the ones that slip through, e.g. inside a mail server's exception message.
 *
 * <p>Mask format: the first character of the local part, {@code ***}, then the domain, kept for diagnosis
 * ({@code jane.doe@example.com} becomes {@code j***@example.com}). Masking twice gives the same text. Not covered:
 * quoted local parts ({@code "jane doe"@example.com}), addresses with more than ten domain labels, and dotless
 * domains ({@code user@localhost}).
 *
 * <p>Cost and safety: text with no {@code @} is returned as is without touching the regex; otherwise one linear scan.
 * The look-behind anchors each local part at the start of its run and every quantifier is possessive or bounded, so
 * no run is rescanned and the regex engine never recurses more than a few levels (an unbounded group repetition
 * recurses once per label, and a hostile {@code "x@b.b.b...."} in a request parameter would overflow the stack inside
 * a log call). If matching still fails, the text is withheld rather than logged unmasked.
 */
public final class EmailMasker {

    /** Logged instead of the text when masking itself fails: never the original, which may hold an address. */
    static final String WITHHELD = "[log text withheld: masking failed]";

    /** RFC 5322 atext (letters and digits widened to Unicode) plus the dot. */
    private static final String LOCAL_CHAR = "[\\p{L}\\p{N}!#$%&'*+/=?^_`{|}~.-]";

    private static final String LABEL = "[\\p{L}\\p{N}-]++";

    /**
     * Local part, then one label, up to eight more, and a TLD that is letters only or punycode ({@code xn--...}), so a
     * module version like {@code java.base@21.0.1} or a bare {@code user@localhost} is not taken for an address.
     */
    private static final Pattern EMAIL = Pattern.compile("(?<!" + LOCAL_CHAR + ")(" + LOCAL_CHAR + "++)@" + "(" + LABEL
            + "(?:\\." + LABEL + "){0,8}\\.(?:(?i:xn--[a-z0-9-]++)|\\p{L}{2,}+))");

    private EmailMasker() {}

    /** Returns {@code text} with every email address masked; null, empty or {@code @}-free text comes back as is. */
    public static String mask(String text) {
        return mask(text, EMAIL);
    }

    /** {@link #mask(String)} with a given pattern (group 1 local part, group 2 domain); package-private for tests. */
    static String mask(String text, Pattern email) {
        if (text == null || text.indexOf('@') < 0) {
            return text;
        }
        try {
            return replace(text, email.matcher(text));
        } catch (StackOverflowError | RuntimeException e) {
            return WITHHELD;
        }
    }

    private static String replace(String text, Matcher matcher) {
        if (!matcher.find()) {
            return text;
        }
        var out = new StringBuilder(text.length());
        do {
            String local = matcher.group(1);
            String first = local.substring(0, Character.charCount(local.codePointAt(0)));
            matcher.appendReplacement(out, "");
            out.append(first).append("***@").append(matcher.group(2));
        } while (matcher.find());
        matcher.appendTail(out);
        return out.toString();
    }
}
