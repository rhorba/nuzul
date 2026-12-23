package ma.nuzul.catalog.adapter.out.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.PublicHotel;
import ma.nuzul.catalog.PublicHotels;
import ma.nuzul.catalog.PublicRoomType;
import ma.nuzul.catalog.application.PhotoProperties;
import ma.nuzul.catalog.domain.HotelStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Answers {@link PublicHotels} with three queries: the ACTIVE hotel, then its room types and its photos (none when it
 * is not found). Photo URLs are built from {@code app.photo.cdn-base-url}.
 */
@Component
class PublicHotelsAdapter implements PublicHotels {

    private final HotelJpaRepository hotels;
    private final RoomTypeJpaRepository roomTypes;
    private final JdbcHotelPhotoRepository photos;
    private final PhotoProperties photoProperties;

    PublicHotelsAdapter(
            HotelJpaRepository hotels,
            RoomTypeJpaRepository roomTypes,
            JdbcHotelPhotoRepository photos,
            PhotoProperties photoProperties) {
        this.hotels = hotels;
        this.roomTypes = roomTypes;
        this.photos = photos;
        this.photoProperties = photoProperties;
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
                                .toList(),
                        photos.findAllByHotel(h.id).stream()
                                .map(p -> photoProperties.urlOf(p.objectKey()))
                                .toList()));
    }
}
