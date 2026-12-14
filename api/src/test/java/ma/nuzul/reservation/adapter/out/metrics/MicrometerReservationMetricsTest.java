package ma.nuzul.reservation.adapter.out.metrics;

import static org.assertj.core.api.Assertions.assertThat;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import ma.nuzul.reservation.application.ReservationOutcomes.ReplaySource;
import org.junit.jupiter.api.Test;

/** Story 6.3: the booking counters exist at 0 from startup and count each outcome under its own name. */
class MicrometerReservationMetricsTest {

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final MicrometerReservationMetrics metrics = new MicrometerReservationMetrics(registry);

    private double count(String name) {
        return registry.get(name).counter().count();
    }

    private double replays(String source) {
        return registry.get(MicrometerReservationMetrics.REPLAYS)
                .tag("source", source)
                .counter()
                .count();
    }

    @Test
    void everySeriesStartsAtZero() {
        assertThat(count(MicrometerReservationMetrics.HELD)).isZero();
        assertThat(count(MicrometerReservationMetrics.SOLD_OUT)).isZero();
        assertThat(count(MicrometerReservationMetrics.CONFIRMED)).isZero();
        assertThat(count(MicrometerReservationMetrics.EXPIRED)).isZero();
        assertThat(replays("cache")).isZero();
        assertThat(replays("database")).isZero();
    }

    @Test
    void eachOutcomeIncrementsOnlyItsCounter() {
        metrics.held();
        metrics.held();
        metrics.soldOut();
        metrics.confirmed();
        metrics.expired();
        metrics.expired();
        metrics.expired();
        metrics.replayed(ReplaySource.CACHE);
        metrics.replayed(ReplaySource.DATABASE);
        metrics.replayed(ReplaySource.DATABASE);

        assertThat(count(MicrometerReservationMetrics.HELD)).isEqualTo(2);
        assertThat(count(MicrometerReservationMetrics.SOLD_OUT)).isEqualTo(1);
        assertThat(count(MicrometerReservationMetrics.CONFIRMED)).isEqualTo(1);
        assertThat(count(MicrometerReservationMetrics.EXPIRED)).isEqualTo(3);
        assertThat(replays("cache")).isEqualTo(1);
        assertThat(replays("database")).isEqualTo(2);
    }
}
