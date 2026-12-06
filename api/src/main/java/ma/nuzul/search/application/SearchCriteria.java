package ma.nuzul.search.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import java.util.Set;
import ma.nuzul.shared.error.DomainValidationException;
import org.jspecify.annotations.Nullable;

/**
 * One public hotel search (story 3.3). The web layer validates user input first; this record still refuses a criteria
 * the search path cannot serve, so a bad call fails here with {@code VALIDATION_FAILED} rather than deep in
 * Elasticsearch or SQL.
 *
 * @param city exact city, as the index's {@code keyword} field and the catalog store it
 * @param checkIn first night of the half-open stay [checkIn, checkOut)
 * @param checkOut departure day, after {@code checkIn} and at most {@value #MAX_NIGHTS} nights later
 * @param guests party size, spread over {@code rooms} rooms of one room type
 * @param rooms 1 to {@value #MAX_ROOMS}
 * @param minPrice lowest nightly price per room in MAD, inclusive; null for no lower bound
 * @param maxPrice highest nightly price per room in MAD, inclusive; null for no upper bound
 * @param stars star ratings to keep; empty for any rating (unrated hotels included)
 * @param amenities amenities a hotel must ALL have; empty for no amenity filter
 * @param page zero-based page number
 * @param size hotels per page, 1 to {@value #MAX_SIZE}
 */
public record SearchCriteria(
        String city,
        LocalDate checkIn,
        LocalDate checkOut,
        int guests,
        int rooms,
        @Nullable BigDecimal minPrice,
        @Nullable BigDecimal maxPrice,
        Set<Integer> stars,
        Set<String> amenities,
        int page,
        int size) {

    public static final int MAX_SIZE = 50;

    /** Rooms per search, as inventory accepts them for a hold. */
    public static final int MAX_ROOMS = 9;

    /**
     * Largest party, as the web form offers it. Also bounds the hotel page's cache key space: without it an anonymous
     * caller could write a fresh Redis entry per guests value.
     */
    public static final int MAX_GUESTS = 30;

    /** Longest stay, as inventory accepts it. */
    public static final int MAX_NIGHTS = 30;

    /**
     * Elasticsearch's default {@code index.max_result_window}: a page reaching past it (plus the one extra hit read to
     * know whether more follow) would be rejected by the cluster.
     */
    public static final int MAX_RESULT_WINDOW = 10_000;

    public SearchCriteria {
        Objects.requireNonNull(city, "city");
        Objects.requireNonNull(checkIn, "checkIn");
        Objects.requireNonNull(checkOut, "checkOut");
        stars = Set.copyOf(stars);
        amenities = Set.copyOf(amenities);
        if (city.isBlank()) {
            throw new DomainValidationException("city is required");
        }
        requireValidStay(checkIn, checkOut, guests, rooms);
        if (size < 1 || size > MAX_SIZE) {
            throw new DomainValidationException("size must be between 1 and " + MAX_SIZE);
        }
        if (page < 0) {
            throw new DomainValidationException("page must not be negative");
        }
        if ((long) page * size + size + 1 > MAX_RESULT_WINDOW) {
            throw new DomainValidationException("page is too deep: at most " + MAX_RESULT_WINDOW + " results");
        }
    }

    /**
     * The stay and party rules shared with the hotel page ({@link HotelStay}): checkOut after checkIn, at most
     * {@value #MAX_NIGHTS} nights, 1 to {@value #MAX_GUESTS} guests, 1 to {@value #MAX_ROOMS} rooms.
     *
     * @throws DomainValidationException VALIDATION_FAILED on the first rule broken
     */
    static void requireValidStay(LocalDate checkIn, LocalDate checkOut, int guests, int rooms) {
        if (!checkOut.isAfter(checkIn)) {
            throw new DomainValidationException("checkOut must be after checkIn");
        }
        if (ChronoUnit.DAYS.between(checkIn, checkOut) > MAX_NIGHTS) {
            throw new DomainValidationException("a stay is at most " + MAX_NIGHTS + " nights");
        }
        if (guests < 1 || guests > MAX_GUESTS) {
            throw new DomainValidationException("guests must be between 1 and " + MAX_GUESTS);
        }
        if (rooms < 1 || rooms > MAX_ROOMS) {
            throw new DomainValidationException("rooms must be between 1 and " + MAX_ROOMS);
        }
    }

    /** Offset of the page's first hotel. */
    public int offset() {
        return page * size;
    }
}
