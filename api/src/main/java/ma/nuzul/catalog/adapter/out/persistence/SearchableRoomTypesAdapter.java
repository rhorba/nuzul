package ma.nuzul.catalog.adapter.out.persistence;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import ma.nuzul.catalog.HotelSnapshot;
import ma.nuzul.catalog.RoomTypeCapacity;
import ma.nuzul.catalog.SearchableRoomTypes;
import ma.nuzul.catalog.domain.HotelStatus;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Answers {@link SearchableRoomTypes}: one query for the capacities, two for a fallback page whatever its size (the
 * hotels, then their room type ids in one batch through {@link HotelSnapshotsAdapter#snapshotsOf}).
 */
@Component
class SearchableRoomTypesAdapter implements SearchableRoomTypes {

    static final int MAX_PAGE_SIZE = 100;

    private final HotelJpaRepository hotels;
    private final RoomTypeJpaRepository roomTypes;
    private final HotelSnapshotsAdapter snapshots;

    SearchableRoomTypesAdapter(
            HotelJpaRepository hotels, RoomTypeJpaRepository roomTypes, HotelSnapshotsAdapter snapshots) {
        this.hotels = hotels;
        this.roomTypes = roomTypes;
        this.snapshots = snapshots;
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, List<RoomTypeCapacity>> byHotel(Collection<UUID> hotelIds) {
        if (hotelIds == null || hotelIds.isEmpty()) {
            return Map.of();
        }
        return roomTypes.findActiveCapacitiesOf(hotelIds).stream()
                .collect(Collectors.groupingBy(
                        RoomTypeJpaRepository.HotelRoomTypeCapacity::getHotelId,
                        LinkedHashMap::new,
                        Collectors.mapping(
                                r -> new RoomTypeCapacity(r.getRoomTypeId(), r.getCapacity()), Collectors.toList())));
    }

    @Override
    @Transactional(readOnly = true)
    public List<HotelSnapshot> activeInCity(String city, Collection<Integer> stars, int page, int size) {
        if (page < 0) {
            throw new IllegalArgumentException("page must not be negative, was " + page);
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("size must be between 1 and " + MAX_PAGE_SIZE + ", was " + size);
        }
        Objects.requireNonNull(city, "city");
        PageRequest pageRequest = PageRequest.of(page, size);
        if (stars == null || stars.isEmpty()) {
            return snapshots.snapshotsOf(
                    hotels.findByStatusAndCityOrderByNameAscIdAsc(HotelStatus.ACTIVE, city, pageRequest));
        }
        // stars is SMALLINT 1..5: any other value matches no hotel (and must not wrap around in a short cast).
        List<Short> starValues = stars.stream()
                .filter(s -> s != null && s >= 1 && s <= 5)
                .map(Integer::shortValue)
                .toList();
        if (starValues.isEmpty()) {
            return List.of();
        }
        List<HotelJpaEntity> found = hotels.findByStatusAndCityAndStarsInOrderByNameAscIdAsc(
                HotelStatus.ACTIVE, city, starValues, pageRequest);
        return snapshots.snapshotsOf(found);
    }
}
