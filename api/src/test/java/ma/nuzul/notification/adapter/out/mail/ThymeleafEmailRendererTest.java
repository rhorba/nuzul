package ma.nuzul.notification.adapter.out.mail;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import ma.nuzul.notification.application.EmailContent;
import ma.nuzul.notification.application.RenderedEmail;
import ma.nuzul.notification.domain.EmailKind;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

/** Story 3.4: the bilingual templates (French first, then English), escaped, with the stay's values formatted. */
class ThymeleafEmailRendererTest {

    private static final UUID RESERVATION = UUID.fromString("7d1f9a52-3c4b-4e8d-9f10-2a3b4c5d6e7f");

    private final ThymeleafEmailRenderer renderer = new ThymeleafEmailRenderer();

    private static EmailContent content(String hotelName, String guestName, BigDecimal total) {
        return new EmailContent(
                RESERVATION,
                guestName,
                hotelName,
                "Marrakech",
                LocalDate.of(2026, 12, 1),
                LocalDate.of(2026, 12, 4),
                3,
                2,
                total);
    }

    private static EmailContent content() {
        return content("Riad Atlas", "Yasmine", new BigDecimal("2100.5"));
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "CONFIRMED | Réservation confirmée / Reservation confirmed — Riad Atlas",
                "CANCELLED | Réservation annulée / Reservation cancelled — Riad Atlas",
                "EXPIRED   | Réservation expirée / Reservation expired — Riad Atlas"
            })
    void theSubjectIsFrenchThenEnglishWithTheHotelName(EmailKind kind, String subject) {
        assertThat(renderer.render(kind, content()).subject()).isEqualTo(subject);
    }

    @ParameterizedTest
    @EnumSource(EmailKind.class)
    void bothPartsCarryTheStayInFrenchThenInEnglish(EmailKind kind) {
        RenderedEmail email = renderer.render(kind, content());

        for (String part : new String[] {email.html(), email.text()}) {
            assertThat(part)
                    .contains("Riad Atlas")
                    .contains("Marrakech")
                    .contains("01/12/2026")
                    .contains("04/12/2026")
                    .contains("2100.50 MAD")
                    .contains(RESERVATION.toString())
                    .contains("Yasmine");
            int french = part.indexOf("Bonjour");
            int english = part.indexOf("Hello");
            assertThat(french).as("French greeting in %s", kind).isNotNegative();
            assertThat(english).as("English greeting after the French one").isGreaterThan(french);
        }
        assertThat(email.html()).contains("<html").contains("lang=\"fr\"").contains("lang=\"en\"");
        assertThat(email.text()).doesNotContain("<p").doesNotContain("<html");
    }

    @Test
    void theConfirmationStatesNightsAndRoomsInBothLanguages() {
        RenderedEmail email = renderer.render(EmailKind.CONFIRMED, content());

        assertThat(email.text())
                .contains("Nuits : 3")
                .contains("Chambres : 2")
                .contains("Nights: 3")
                .contains("Rooms: 2");
        assertThat(email.html()).contains("Réservation confirmée").contains("Reservation confirmed");
    }

    @Test
    void theTotalIsRoundedHalfUpToTwoDecimals() {
        assertThat(renderer.render(EmailKind.CONFIRMED, content("Riad", "Y", new BigDecimal("1234.565")))
                        .text())
                .contains("1234.57 MAD");
        assertThat(renderer.render(EmailKind.CONFIRMED, content("Riad", "Y", new BigDecimal("700")))
                        .text())
                .contains("700.00 MAD");
    }

    @Test
    void dataIsEscapedInTheHtmlPart() {
        RenderedEmail email = renderer.render(
                EmailKind.CONFIRMED, content("Riad <script>alert(1)</script> & Co", "<b>Eve</b>", new BigDecimal("1")));

        assertThat(email.html())
                .doesNotContain("<script>")
                .doesNotContain("<b>Eve</b>")
                .contains("Riad &lt;script&gt;alert(1)&lt;/script&gt; &amp; Co")
                .contains("&lt;b&gt;Eve&lt;/b&gt;");
    }

    @Test
    void aLineBreakInTheHotelNameNeverReachesTheSubjectHeader() {
        RenderedEmail email =
                renderer.render(EmailKind.CONFIRMED, content("Riad\r\nBcc: x@evil.test", "Y", BigDecimal.ONE));

        assertThat(email.subject()).doesNotContain("\r").doesNotContain("\n").endsWith("Riad Bcc: x@evil.test");
    }
}
