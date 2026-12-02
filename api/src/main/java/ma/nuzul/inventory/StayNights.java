package ma.nuzul.inventory;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Inventory's published API for the public hotel page (story 4.3): each night of a stay, priced and counted, so the
 * page can show why a room type is sold out and still render its nightly breakdown.
 */
public interface StayNights {

    /**
     * For each given room type (unknown ids included), one {@link StayNight} per night of the half-open stay
     * [checkIn, checkOut), ascending: its {@code price_mad} (exact NUMERIC as BigDecimal, never a double) and its free
     * rooms ({@code total - reserved}), each null when the night has no rate or no inventory row. No room types gives
     * an empty map without querying. One read-only statement, no locks: a snapshot the hold re-checks.
     *
     * <p>A room type can take {@code rooms} rooms for the stay exactly when every night has a price and at least
     * {@code rooms} free; its total is then the sum of the prices times {@code rooms}, as
     * {@link StayAvailability#stayTotals} computes it.
     *
     * @throws ma.nuzul.shared.error.DomainValidationException VALIDATION_FAILED when checkOut is not after checkIn or
     *     the stay is longer than 30 nights
     */
    Map<UUID, List<StayNight>> byNight(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut);
}
