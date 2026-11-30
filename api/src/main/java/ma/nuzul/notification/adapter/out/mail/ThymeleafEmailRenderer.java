package ma.nuzul.notification.adapter.out.mail;

import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import ma.nuzul.notification.application.EmailContent;
import ma.nuzul.notification.application.EmailDeliveryException;
import ma.nuzul.notification.application.EmailRenderer;
import ma.nuzul.notification.application.RenderedEmail;
import ma.nuzul.notification.domain.EmailKind;
import org.springframework.stereotype.Component;
import org.thymeleaf.TemplateEngine;
import org.thymeleaf.context.Context;
import org.thymeleaf.templatemode.TemplateMode;
import org.thymeleaf.templateresolver.ClassLoaderTemplateResolver;

/**
 * Renders the guest emails from {@code templates/email/<kind>.html} and {@code <kind>.txt}, French first, then
 * English. Values are formatted here (dates dd/MM/yyyy, the total rounded half-up to 2 decimals and suffixed MAD,
 * the same in both languages) and every value goes through {@code th:text} / {@code [[...]]}, so the HTML part is
 * escaped. The subject is built here, with any line break in the hotel name flattened to a space (no header
 * injection through a catalog name).
 *
 * <p>Its own plain template engine (Thymeleaf core, standard dialect; no Spring web integration): the text templates
 * need TEXT mode, and the email templates stay out of MVC view resolution. The templates only read model variables.
 */
@Component
class ThymeleafEmailRenderer implements EmailRenderer {

    static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy", Locale.ROOT);

    private static final Map<EmailKind, String> SUBJECTS = Map.of(
            EmailKind.CONFIRMED, "Réservation confirmée / Reservation confirmed — ",
            EmailKind.CANCELLED, "Réservation annulée / Reservation cancelled — ",
            EmailKind.EXPIRED, "Réservation expirée / Reservation expired — ");

    private final TemplateEngine engine = new TemplateEngine();

    ThymeleafEmailRenderer() {
        engine.addTemplateResolver(resolver(TemplateMode.HTML, "*.html", 1));
        engine.addTemplateResolver(resolver(TemplateMode.TEXT, "*.txt", 2));
    }

    private static ClassLoaderTemplateResolver resolver(TemplateMode mode, String pattern, int order) {
        var resolver = new ClassLoaderTemplateResolver();
        resolver.setPrefix("templates/email/");
        resolver.setTemplateMode(mode);
        resolver.setCharacterEncoding(StandardCharsets.UTF_8.name());
        resolver.setResolvablePatterns(Set.of(pattern));
        resolver.setOrder(order);
        resolver.setCheckExistence(true);
        return resolver;
    }

    @Override
    public RenderedEmail render(EmailKind kind, EmailContent content) {
        String name = kind.name().toLowerCase(Locale.ROOT);
        try {
            Context context = new Context(Locale.ROOT, model(content));
            return new RenderedEmail(
                    subject(kind, content.hotelName()),
                    engine.process(name + ".txt", context),
                    engine.process(name + ".html", context));
        } catch (RuntimeException e) {
            throw EmailDeliveryException.of(e);
        }
    }

    static String subject(EmailKind kind, String hotelName) {
        return SUBJECTS.get(kind) + hotelName.replaceAll("[\\r\\n]+", " ");
    }

    private static Map<String, Object> model(EmailContent content) {
        return Map.of(
                "reference", content.reservationId().toString(),
                "guestName", content.guestName(),
                "hotelName", content.hotelName(),
                "city", content.city(),
                "checkIn", DATE.format(content.checkIn()),
                "checkOut", DATE.format(content.checkOut()),
                "nights", content.nights(),
                "rooms", content.rooms(),
                "total", content.totalMad().setScale(2, RoundingMode.HALF_UP).toPlainString() + " MAD");
    }
}
