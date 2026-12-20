package ma.nuzul.inventory.adapter.in.web;

import java.math.BigDecimal;
import java.time.LocalDate;
import ma.nuzul.inventory.domain.CalendarNight;
import org.jspecify.annotations.Nullable;

/**
 * One night of the admin calendar. {@code total} is null when the night has no inventory row ({@code reserved} is
 * then 0); {@code priceMad} and {@code refundable} are null when it has no rate.
 */
record CalendarNightResponse(
        LocalDate night,
        @Nullable Integer total,
        int reserved,
        @Nullable BigDecimal priceMad,
        @Nullable Boolean refundable) {

    static CalendarNightResponse from(CalendarNight n) {
        return new CalendarNightResponse(n.night(), n.total(), n.reserved(), n.priceMad(), n.refundable());
    }
}
