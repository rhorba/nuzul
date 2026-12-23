package ma.nuzul.search.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A hotel and every one of its room types, priced for one stay (story 4.3).
 *
 * @param address null when the hotel has none
 * @param stars 1 to 5, null when unrated
 * @param roomTypes available room types first, cheapest stay total first, then the unavailable ones; ties and the
 *     unavailable group by name, then id
 * @param photos public URLs of the hotel's photos, oldest first (story 5.3); empty when it has none
 */
public record HotelPage(
        UUID id,
        String name,
        String city,
        @Nullable String address,
        @Nullable Integer stars,
        List<String> amenities,
        List<RoomTypeOffer> roomTypes,
        List<String> photos) {

    public HotelPage {
        amenities = List.copyOf(amenities);
        roomTypes = List.copyOf(roomTypes);
        photos = List.copyOf(photos);
    }

    /** Why a room type cannot take the stay. */
    public enum UnavailableReason {
        /** {@code capacity * rooms < guests}: the party does not fit, whatever is free. */
        TOO_SMALL,
        /** A night of the stay has no inventory row, no rate, or fewer free rooms than asked for. */
        SOLD_OUT
    }

    /**
     * One room type on the page.
     *
     * @param unavailableReason null exactly when {@code available}; TOO_SMALL wins over SOLD_OUT
     * @param stayTotalMad the exact total for the stay and all rooms (sum of the nightly prices times rooms), only
     *     when available
     * @param nights every night of the stay, ascending, priced whenever it has a rate, even when sold out
     */
    public record RoomTypeOffer(
            UUID roomTypeId,
            String name,
            int capacity,
            @Nullable String bedConfig,
            boolean available,
            @Nullable UnavailableReason unavailableReason,
            @Nullable BigDecimal stayTotalMad,
            List<NightPrice> nights) {

        public RoomTypeOffer {
            nights = List.copyOf(nights);
        }
    }

    /**
     * One night of a room type's stay.
     *
     * @param priceMad the night's rate per room, null when the night has no rate
     */
    public record NightPrice(LocalDate night, @Nullable BigDecimal priceMad) {}
}
