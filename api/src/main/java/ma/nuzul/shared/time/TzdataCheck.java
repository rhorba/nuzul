package ma.nuzul.shared.time;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.zone.ZoneRules;
import java.time.zone.ZoneRulesProvider;
import java.util.function.Function;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Warns at startup when the JVM's time-zone data is too old for Morocco. Since 20 September 2026 Morocco stays on GMT
 * all year (IANA tzdata 2026c); an older JDK still applies UTC+1, so "today" in Africa/Casablanca would be one day
 * ahead between 23:00 and midnight. The check probes the rules themselves (a winter instant must be +00:00) rather
 * than parsing version names, and it never stops the app: a stale JDK costs one WARN.
 */
@Component
class TzdataCheck {

    private static final Logger log = LoggerFactory.getLogger(TzdataCheck.class);

    static final String CASABLANCA = "Africa/Casablanca";
    /* Winter 2026, after the switch to permanent GMT: tzdata >= 2026c gives +00:00 here, older data +01:00. */
    static final Instant PROBE = Instant.parse("2026-12-01T12:00:00Z");

    private final ZoneId zone;
    private final Function<String, ZoneRules> rules;
    private final Supplier<String> version;

    @Autowired
    TzdataCheck(@Value("${app.time-zone}") ZoneId zone) {
        this(zone, id -> ZoneRulesProvider.getRules(id, false), TzdataCheck::jvmVersion);
    }

    TzdataCheck(ZoneId zone, Function<String, ZoneRules> rules, Supplier<String> version) {
        this.zone = zone;
        this.rules = rules;
        this.version = version;
    }

    /** Returns false only when the data is known to be stale; lookup failures are logged and count as unknown. */
    @EventListener(ApplicationReadyEvent.class)
    boolean check() {
        try {
            String tzdb = version.get();
            log.info("Time zone {} with JVM tzdata {}", zone.getId(), tzdb);
            if (!CASABLANCA.equals(zone.getId())) {
                return true;
            }
            ZoneOffset offset = rules.apply(CASABLANCA).getOffset(PROBE);
            if (!ZoneOffset.UTC.equals(offset)) {
                log.warn(
                        "JVM tzdata {} predates 2026c: {} is {} on {} instead of +00:00 (Morocco permanent GMT since "
                                + "2026-09-20), so 'today' may be one day ahead between 23:00 and midnight. Update the JDK.",
                        tzdb,
                        CASABLANCA,
                        offset,
                        PROBE);
                return false;
            }
            return true;
        } catch (RuntimeException e) {
            log.warn("Could not check the JVM tzdata for {}: {}", zone.getId(), e.toString());
            return true;
        }
    }

    private static String jvmVersion() {
        return ZoneRulesProvider.getVersions(CASABLANCA).lastKey();
    }
}
