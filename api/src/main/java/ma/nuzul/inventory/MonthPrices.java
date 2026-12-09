package ma.nuzul.inventory;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * One month's nightly rates over some room types (see {@link MonthlyPrices}): the lowest and the highest, exact.
 *
 * @param min the cheapest nightly rate that month
 * @param max the dearest nightly rate that month, never below {@code min}
 */
public record MonthPrices(BigDecimal min, BigDecimal max) {

    public MonthPrices {
        Objects.requireNonNull(min, "min");
        Objects.requireNonNull(max, "max");
        if (min.compareTo(max) > 0) {
            throw new IllegalArgumentException("min " + min + " is above max " + max);
        }
    }
}
