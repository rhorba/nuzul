package ma.nuzul.inventory.application;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.inventory.StayNight;
import ma.nuzul.inventory.StayNights;
import ma.nuzul.inventory.domain.StayRange;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Validates the stay (even for an empty list, like {@link StayAvailabilityService}), reads the stocked or priced nights
 * in one statement, then fills every missing night with nulls so each room type gets exactly one entry per night.
 */
@Service
@Transactional(readOnly = true)
class StayNightsService implements StayNights {

    private final StayNightsPort nights;

    StayNightsService(StayNightsPort nights) {
        this.nights = nights;
    }

    @Override
    public Map<UUID, List<StayNight>> byNight(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut) {
        StayRange stay = new StayRange(checkIn, checkOut);
        if (roomTypeIds == null || roomTypeIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, Map<LocalDate, StayNight>> found = new HashMap<>();
        for (StayNightsPort.RoomTypeNight row : nights.nights(roomTypeIds, stay.checkIn(), stay.checkOut())) {
            found.computeIfAbsent(row.roomTypeId(), id -> new HashMap<>())
                    .put(row.night().night(), row.night());
        }
        Map<UUID, List<StayNight>> result = new LinkedHashMap<>();
        for (UUID roomTypeId : roomTypeIds) {
            Map<LocalDate, StayNight> known = found.getOrDefault(roomTypeId, Map.of());
            List<StayNight> perNight = new ArrayList<>(stay.nights());
            for (LocalDate night = stay.checkIn(); night.isBefore(stay.checkOut()); night = night.plusDays(1)) {
                StayNight n = known.get(night);
                perNight.add(n != null ? n : new StayNight(night, null, null));
            }
            result.put(roomTypeId, List.copyOf(perNight));
        }
        return result;
    }
}
