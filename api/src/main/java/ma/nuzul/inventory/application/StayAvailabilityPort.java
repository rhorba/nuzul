package ma.nuzul.inventory.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/**
 * Out-port for search availability: reads room_inventory and rate together, so it belongs to neither
 * {@link InventoryRepositoryPort} nor {@link RateRepositoryPort} (and neither fake has to carry it).
 */
public interface StayAvailabilityPort {

    /**
     * The room types among {@code roomTypeIds} whose {@code nights} nights of [checkIn, checkOut) all have an
     * inventory row with at least {@code rooms} free rooms and a rate, mapped to sum(price_mad) * rooms.
     */
    Map<UUID, BigDecimal> stayTotals(
            Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut, int nights, int rooms);
}
