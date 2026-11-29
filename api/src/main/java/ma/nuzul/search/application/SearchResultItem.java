package ma.nuzul.search.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One hotel in a search result, priced from Postgres (story 3.3).
 *
 * @param stars 1 to 5, null when unrated
 * @param roomTypeId the hotel's cheapest room type that fits the party and is free and priced every night
 * @param stayTotalMad exact total for the stay and all rooms of that room type
 * @param nightlyFromMad {@code stayTotalMad / (nights * rooms)}, two decimals, half-up
 */
public record SearchResultItem(
        UUID hotelId,
        String name,
        String city,
        @Nullable Integer stars,
        List<String> amenities,
        UUID roomTypeId,
        BigDecimal stayTotalMad,
        BigDecimal nightlyFromMad) {

    public SearchResultItem {
        amenities = List.copyOf(amenities);
    }
}
