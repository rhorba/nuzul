package ma.nuzul.search.adapter.in.web;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import ma.nuzul.inventory.StayAvailability;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchResult;
import ma.nuzul.search.application.SearchResultItem;
import ma.nuzul.search.application.SearchUseCase;
import ma.nuzul.shared.error.DomainValidationException;
import org.jspecify.annotations.Nullable;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public hotel search (story 3.3), open to anonymous callers for GET only. Every invalid input is a 400
 * {@code VALIDATION_FAILED}: the bounds here are checked before the search, and {@link SearchCriteria} checks the stay
 * length, the party and the paging depth again.
 */
@RestController
@RequestMapping("/api/v1/search")
class SearchController {

    static final int MAX_CITY_LENGTH = 100;

    /** No control characters (Postgres text refuses NUL; nothing legitimate needs them). */
    static final String NO_CONTROL_CHARS = "[^\\p{Cntrl}]*";

    static final int MAX_AMENITIES = 10;
    static final int MAX_AMENITY_LENGTH = 50;

    private final SearchUseCase search;
    private final Clock clock;

    SearchController(SearchUseCase search, Clock clock) {
        this.search = search;
        this.clock = clock;
    }

    /** {@code checkIn} may be today (in the application time zone), not earlier, and must fall in the booking window. */
    @GetMapping
    SearchResponse search(
            @RequestParam @NotBlank @Size(max = MAX_CITY_LENGTH) @Pattern(regexp = NO_CONTROL_CHARS) String city,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkIn,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkOut,
            @RequestParam(defaultValue = "2") @Min(1) int guests,
            @RequestParam(defaultValue = "1") @Min(1) @Max(SearchCriteria.MAX_ROOMS) int rooms,
            @RequestParam(required = false) @Nullable @DecimalMin("0") @Digits(integer = 8, fraction = 2)
                    BigDecimal minPrice,
            @RequestParam(required = false) @Nullable @DecimalMin("0") @Digits(integer = 8, fraction = 2)
                    BigDecimal maxPrice,
            @RequestParam(required = false) @Nullable List<@NotNull @Min(1) @Max(5) Integer> stars,
            @RequestParam(required = false) @Nullable @Size(max = MAX_AMENITIES)
                    List<@NotBlank @Size(max = MAX_AMENITY_LENGTH) @Pattern(regexp = NO_CONTROL_CHARS) String>
                            amenities,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(SearchCriteria.MAX_SIZE) int size) {
        LocalDate today = LocalDate.now(clock);
        if (checkIn.isBefore(today)) {
            throw new DomainValidationException("checkIn must not be in the past");
        }
        if (!checkIn.isBefore(today.plusDays(StayAvailability.BOOKING_WINDOW_DAYS))) {
            throw new DomainValidationException(
                    "checkIn must be within " + StayAvailability.BOOKING_WINDOW_DAYS + " days");
        }
        if (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0) {
            throw new DomainValidationException("minPrice must not be above maxPrice");
        }
        var criteria = new SearchCriteria(
                city,
                checkIn,
                checkOut,
                guests,
                rooms,
                minPrice,
                maxPrice,
                stars == null ? Set.of() : Set.copyOf(stars),
                amenities == null ? Set.of() : Set.copyOf(amenities),
                page,
                size);
        return SearchResponse.from(search.search(criteria));
    }

    record SearchResponse(List<Item> items, int page, int size, boolean hasMore, boolean degraded) {

        static SearchResponse from(SearchResult result) {
            return new SearchResponse(
                    result.items().stream().map(Item::from).toList(),
                    result.page(),
                    result.size(),
                    result.hasMore(),
                    result.degraded());
        }
    }

    record Item(
            UUID hotelId,
            String name,
            String city,
            @Nullable Integer stars,
            List<String> amenities,
            UUID roomTypeId,
            BigDecimal stayTotalMad,
            BigDecimal nightlyFromMad) {

        static Item from(SearchResultItem item) {
            return new Item(
                    item.hotelId(),
                    item.name(),
                    item.city(),
                    item.stars(),
                    item.amenities(),
                    item.roomTypeId(),
                    item.stayTotalMad(),
                    item.nightlyFromMad());
        }
    }
}
