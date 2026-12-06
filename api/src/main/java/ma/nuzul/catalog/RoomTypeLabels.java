package ma.nuzul.catalog;

import java.util.Optional;
import java.util.UUID;

/**
 * Catalog's published API for reservation display: a room type's name with its hotel's id, name and city, in one
 * query. Any hotel status, unlike {@link PublicHotels} and {@link BookableRoomTypes}: a reservation made before its
 * hotel was retired must still show what was booked.
 */
public interface RoomTypeLabels {

    /** Empty when the room type is unknown. */
    Optional<RoomTypeLabel> find(UUID roomTypeId);
}
