package ma.nuzul.inventory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** One month's rate range: both bounds required, the lowest never above the highest. */
class MonthPricesTest {

    @Test
    void aSingleRateIsBothBounds() {
        var prices = new MonthPrices(new BigDecimal("300.00"), new BigDecimal("300.00"));

        assertThat(prices.min()).isEqualByComparingTo("300.00");
        assertThat(prices.max()).isEqualByComparingTo("300.00");
    }

    @Test
    void refusesAMinAboveTheMaxOrAMissingBound() {
        assertThatThrownBy(() -> new MonthPrices(new BigDecimal("300.01"), new BigDecimal("300.00")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new MonthPrices(null, BigDecimal.ONE)).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(() -> new MonthPrices(BigDecimal.ONE, null)).isInstanceOf(NullPointerException.class);
    }
}
