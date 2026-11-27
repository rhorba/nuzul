package ma.nuzul.catalog;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Catalog's published API for public search (story 3.3): the room types search prices for a party, and the
 * Postgres fallback page when the search index is unavailable. Only ACTIVE hotels are ever returned.
 */
public interface SearchableRoomTypes {

    /**
     * Each given ACTIVE hotel's room types with their capacity, ascending by room type id (as Postgres orders uuids),
     * in one query. Inactive or unknown hotels and hotels without room types are absent; no hotels gives an empty map
     * without querying.
     */
    Map<UUID, List<RoomTypeCapacity>> byHotel(Collection<UUID> hotelIds);

    /**
     * The degraded-search page: ACTIVE hotels whose city equals {@code city} exactly (case-sensitive, as the search
     * index's {@code keyword} city field matches it), restricted to the given star ratings when {@code stars} is not
     * empty (an unrated hotel then never matches), ordered by name then id, {@code size} hotels from offset
     * {@code page * size}. Each snapshot carries its room type ids, read in one batched query for the whole page.
     *
     * @throws IllegalArgumentException when {@code page} is negative or {@code size} is outside 1..100
     */
    List<HotelSnapshot> activeInCity(String city, Collection<Integer> stars, int page, int size);
}
