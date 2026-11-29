package ma.nuzul.inventory.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.inventory.StayAvailability;
import ma.nuzul.inventory.domain.RoomCount;
import ma.nuzul.inventory.domain.StayRange;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Validates the stay and room count (even for an empty list, so a bad request fails the same way whatever it asks
 * about), then asks the repository for one grouped query; nothing is queried for an empty room-type list.
 */
@Service
@Transactional(readOnly = true)
class StayAvailabilityService implements StayAvailability {

    private final StayAvailabilityPort availability;

    StayAvailabilityService(StayAvailabilityPort availability) {
        this.availability = availability;
    }

    @Override
    public Map<UUID, BigDecimal> stayTotals(
            Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut, int rooms) {
        StayRange stay = new StayRange(checkIn, checkOut);
        RoomCount.requireValid(rooms);
        if (roomTypeIds == null || roomTypeIds.isEmpty()) {
            return Map.of();
        }
        return availability.stayTotals(roomTypeIds, stay.checkIn(), stay.checkOut(), stay.nights(), rooms);
    }
}
