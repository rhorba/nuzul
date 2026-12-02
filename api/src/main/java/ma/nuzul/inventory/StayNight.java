package ma.nuzul.inventory;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;

/**
 * One night of a room type, as {@link StayNights} reads it.
 *
 * @param priceMad the night's rate, exact NUMERIC; null when the night has no rate
 * @param free rooms left to book ({@code total - reserved}); null when the night has no inventory row
 */
public record StayNight(
        LocalDate night,
        @Nullable BigDecimal priceMad,
        @Nullable Integer free) {}
