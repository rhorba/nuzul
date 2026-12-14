package ma.nuzul.reservation.adapter.out.metrics;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.EnumMap;
import java.util.Locale;
import java.util.Map;
import ma.nuzul.reservation.application.ReservationOutcomes;
import org.springframework.stereotype.Component;

/**
 * The booking flow's counters (system design, "Observability"), Prometheus names in brackets:
 *
 * <ul>
 *   <li>{@code reservations.held} ({@code reservations_held_total}): new holds committed
 *   <li>{@code reservation.sold.out} ({@code reservation_sold_out_total}): holds refused with 409 SOLD_OUT
 *   <li>{@code idempotency.replays} ({@code idempotency_replays_total}), tag {@code source} (cache|database): retried
 *       holds answered without a second booking
 *   <li>{@code reservations.confirmed} ({@code reservations_confirmed_total}): holds paid and confirmed
 *   <li>{@code holds.expired} ({@code holds_expired_total}): holds expired by the job, rooms released
 * </ul>
 *
 * Every counter is registered up front, so each series exists at 0 before its first event (alert queries and
 * {@code rate()} then see a series, not "no data"). Counted per replica; sum across pods in queries. No tags carry
 * guest, hotel or reservation data.
 */
@Component
class MicrometerReservationMetrics implements ReservationOutcomes {

    static final String HELD = "reservations.held";
    static final String SOLD_OUT = "reservation.sold.out";
    static final String REPLAYS = "idempotency.replays";
    static final String CONFIRMED = "reservations.confirmed";
    static final String EXPIRED = "holds.expired";

    private final Counter held;
    private final Counter soldOut;
    private final Counter confirmed;
    private final Counter expired;
    private final Map<ReplaySource, Counter> replays = new EnumMap<>(ReplaySource.class);

    MicrometerReservationMetrics(MeterRegistry registry) {
        held = Counter.builder(HELD).description("New holds committed").register(registry);
        soldOut = Counter.builder(SOLD_OUT)
                .description("Holds refused because a night was sold out")
                .register(registry);
        confirmed = Counter.builder(CONFIRMED)
                .description("Holds paid and confirmed")
                .register(registry);
        expired = Counter.builder(EXPIRED)
                .description("Holds expired and released by the expiry job")
                .register(registry);
        for (ReplaySource source : ReplaySource.values()) {
            replays.put(
                    source,
                    Counter.builder(REPLAYS)
                            .description("Retried hold requests answered from their first result")
                            .tag("source", source.name().toLowerCase(Locale.ROOT))
                            .register(registry));
        }
    }

    @Override
    public void held() {
        held.increment();
    }

    @Override
    public void soldOut() {
        soldOut.increment();
    }

    @Override
    public void replayed(ReplaySource source) {
        replays.get(source).increment();
    }

    @Override
    public void confirmed() {
        confirmed.increment();
    }

    @Override
    public void expired() {
        expired.increment();
    }
}
