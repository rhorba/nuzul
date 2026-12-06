package ma.nuzul.catalog.adapter.out.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.PublicHotel;
import ma.nuzul.catalog.PublicHotels;
import ma.nuzul.catalog.PublicRoomType;
import ma.nuzul.catalog.domain.HotelStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Answers {@link PublicHotels} with two queries: the ACTIVE hotel, then its room types (none when it is not found). */
@Component
class PublicHotelsAdapter implements PublicHotels {

    private final HotelJpaRepository hotels;
    private final RoomTypeJpaRepository roomTypes;

    PublicHotelsAdapter(HotelJpaRepository hotels, RoomTypeJpaRepository roomTypes) {
        this.hotels = hotels;
        this.roomTypes = roomTypes;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PublicHotel> findActive(UUID hotelId) {
        return hotels.findByIdAndStatus(hotelId, HotelStatus.ACTIVE)
                .map(h -> new PublicHotel(
                        h.id,
                        h.name,
                        h.city,
                        h.address,
                        h.stars == null ? null : h.stars.intValue(),
                        h.amenities == null ? List.of() : List.of(h.amenities),
                        roomTypes.findByHotelIdOrderByNameAscIdAsc(h.id).stream()
                                .map(r -> new PublicRoomType(r.id, r.name, r.capacity, r.bedConfig))
                                .toList()));
    }
}
