package ma.nuzul.catalog.application;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.domain.HotelPhoto;

/**
 * Out-port for confirmed hotel photos. Not owner-scoped: the service has checked the hotel belongs to the caller, and
 * every photo lookup is scoped to that hotel.
 */
public interface HotelPhotoRepositoryPort {

    int countByHotel(UUID hotelId);

    boolean existsByKey(String objectKey);

    /** The hotel's photos, oldest first (createdAt, then id). */
    List<HotelPhoto> findAllByHotel(UUID hotelId);

    Optional<HotelPhoto> findByIdAndHotel(UUID id, UUID hotelId);

    /**
     * Inserts the photo unless its key is already recorded (DUPLICATE_KEY, checked first) or its hotel already has
     * {@code maxPerHotel} photos (CAP_REACHED). Both checks and the insert are serialized per hotel, so concurrent
     * confirms never exceed the cap, and a confirm racing a confirm of the same key always hears DUPLICATE_KEY.
     */
    InsertOutcome insertWithinCap(HotelPhoto photo, int maxPerHotel);

    /** Deletes the row; false when there was none. */
    boolean delete(UUID id, UUID hotelId);

    enum InsertOutcome {
        INSERTED,
        CAP_REACHED,
        DUPLICATE_KEY
    }
}
