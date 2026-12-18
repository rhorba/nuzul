package ma.nuzul.inventory.domain;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;

/**
 * One night of a room type's admin calendar: its inventory row and its rate, either of which may be missing.
 *
 * @param total the night's room total; null when the night has no room_inventory row
 * @param reserved rooms already reserved; 0 when the night has no room_inventory row
 * @param priceMad the night's rate, exact NUMERIC; null when the night has no rate row
 * @param refundable whether the rate is refundable; null when the night has no rate row
 */
public record CalendarNight(
        LocalDate night,
        @Nullable Integer total,
        int reserved,
        @Nullable BigDecimal priceMad,
        @Nullable Boolean refundable) {}
