package ma.nuzul.search.application;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One hotel as the search index sees it (story 3.2): a projection rebuilt from Postgres, never authoritative. Prices
 * are the cheapest and the dearest room-type rate per calendar month, so a "max price in December" (or "min price")
 * pre-filter is one range query.
 *
 * @param lat latitude, null together with {@code lon} when the hotel has no coordinates (no location is indexed)
 * @param stars 1 to 5, null when unrated
 * @param minPriceByMonth keyed {@code yyyy-MM}; any other key would be mapped by Elasticsearch as a guessed type
 * @param maxPriceByMonth the highest nightly rate per month, keyed like {@code minPriceByMonth}
 */
public record HotelDocument(
        UUID id,
        String name,
        String city,
        @Nullable Double lat,
        @Nullable Double lon,
        @Nullable Integer stars,
        List<String> amenities,
        Map<String, BigDecimal> minPriceByMonth,
        Map<String, BigDecimal> maxPriceByMonth) {

    public HotelDocument {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(city, "city");
        if ((lat == null) != (lon == null)) {
            throw new IllegalArgumentException("lat and lon must both be set or both be null");
        }
        amenities = List.copyOf(amenities);
        minPriceByMonth = Map.copyOf(minPriceByMonth);
        minPriceByMonth.keySet().forEach(key -> requireMonthKey("minPriceByMonth", key));
        maxPriceByMonth = Map.copyOf(maxPriceByMonth);
        maxPriceByMonth.keySet().forEach(key -> requireMonthKey("maxPriceByMonth", key));
    }

    /** Strict yyyy-MM (YearMonth.parse alone would also accept a signed or 5-digit year). */
    private static void requireMonthKey(String field, String key) {
        try {
            if (key.length() == 7) {
                YearMonth.parse(key);
                return;
            }
        } catch (DateTimeParseException e) {
            // fall through to the error below
        }
        throw new IllegalArgumentException(field + " key must be yyyy-MM, was " + key);
    }
}
