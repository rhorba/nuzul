package ma.nuzul.reservation.application;

/**
 * Business outcomes of the booking flow, counted for the dashboard and alerts (system design, "Observability"). Each
 * call is one event that has already happened (a committed hold, a committed confirmation...). Implementations hold
 * no guest data and never throw into the booking flow.
 */
public interface ReservationOutcomes {

    /** A new hold committed (replays are counted by {@link #replayed}, not here). */
    void held();

    /** A hold was refused because a night was full, unstocked or unpriced (409 SOLD_OUT). */
    void soldOut();

    /** A retried hold request got its first answer back from the idempotency cache or from Postgres. */
    void replayed(ReplaySource source);

    /** A hold was paid and confirmed by this call (a replayed confirm of a CONFIRMED reservation is not counted). */
    void confirmed();

    /** A due hold was expired and its rooms released. */
    void expired();

    enum ReplaySource {
        CACHE,
        DATABASE
    }
}
