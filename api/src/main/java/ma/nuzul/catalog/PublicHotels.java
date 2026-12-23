package ma.nuzul.catalog;

import java.util.Optional;
import java.util.UUID;

/**
 * Catalog's published API for the public hotel page (story 4.3): what a guest may see of one hotel and its room types.
 * Only ACTIVE hotels are ever returned.
 */
public interface PublicHotels {

    /**
     * The hotel with its room types ordered by name then id and its photo URLs oldest first, in three read-only
     * queries; empty when the hotel is unknown or INACTIVE (deliberately indistinguishable).
     */
    Optional<PublicHotel> findActive(UUID hotelId);
}
