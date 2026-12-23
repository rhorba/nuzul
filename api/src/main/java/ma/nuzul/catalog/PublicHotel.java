package ma.nuzul.catalog;

import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * An ACTIVE hotel as a guest sees it on its page (story 4.3). Read-only and detached: no owner, status or version.
 *
 * @param address null when the hotel has none
 * @param stars 1 to 5, null when unrated
 * @param roomTypes the hotel's room types, ordered by name then id; empty when it has none
 * @param photos public URLs of the hotel's confirmed photos, oldest first (story 5.3); empty when it has none
 */
public record PublicHotel(
        UUID id,
        String name,
        String city,
        @Nullable String address,
        @Nullable Integer stars,
        List<String> amenities,
        List<PublicRoomType> roomTypes,
        List<String> photos) {

    public PublicHotel {
        amenities = List.copyOf(amenities);
        roomTypes = List.copyOf(roomTypes);
        photos = List.copyOf(photos);
    }
}
