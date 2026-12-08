package ma.nuzul.catalog;

import java.util.Collection;
import java.util.Map;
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

    /**
     * The labels of several room types in one query (a page of reservations), keyed by room type id. Unknown ids are
     * absent from the map; an empty input reads nothing.
     */
    Map<UUID, RoomTypeLabel> findAll(Collection<UUID> roomTypeIds);
}
