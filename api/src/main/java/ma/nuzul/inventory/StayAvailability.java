package ma.nuzul.inventory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** Inventory's published API for search (story 3.3): which room types can take a stay right now, and at what total. */
public interface StayAvailability {

    /**
     * Nights can only be stocked and booked in [today, today + this many days) (the inventory booking window): a stay
     * starting later can never be available, so callers may refuse it up front.
     */
    int BOOKING_WINDOW_DAYS = ma.nuzul.inventory.domain.BookingWindow.DAYS;

    /**
     * For each given room type that has at least {@code rooms} free rooms ({@code total - reserved}) and a rate on
     * EVERY night of the half-open stay [checkIn, checkOut), the exact stay total: the sum of those nights'
     * {@code price_mad} times {@code rooms}, computed in SQL as NUMERIC, never a double. A room type with any night
     * lacking an inventory row, a rate or enough free rooms is absent, as are unknown ids; no room types gives an empty
     * map without querying. One read-only statement, no locks: the answer is a snapshot, the hold re-checks it.
     *
     * @throws ma.nuzul.shared.error.DomainValidationException VALIDATION_FAILED when checkOut is not after checkIn, the
     *     stay is longer than 30 nights, or {@code rooms} is outside 1..9
     */
    Map<UUID, BigDecimal> stayTotals(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut, int rooms);
}
