package ma.nuzul.search.application;

import java.time.LocalDate;
import java.util.Objects;
import java.util.UUID;

/**
 * One hotel page request (story 4.3): a hotel and the stay to price it for. The stay and party are checked by the same
 * rules as {@link SearchCriteria}, so a stay search accepts is accepted here and vice versa.
 *
 * @param checkIn first night of the half-open stay [checkIn, checkOut)
 * @param checkOut departure day, after {@code checkIn} and at most {@value SearchCriteria#MAX_NIGHTS} nights later
 * @param guests party size, spread over {@code rooms} rooms of one room type
 * @param rooms 1 to {@value SearchCriteria#MAX_ROOMS}
 */
public record HotelStay(UUID hotelId, LocalDate checkIn, LocalDate checkOut, int guests, int rooms) {

    public HotelStay {
        Objects.requireNonNull(hotelId, "hotelId");
        Objects.requireNonNull(checkIn, "checkIn");
        Objects.requireNonNull(checkOut, "checkOut");
        SearchCriteria.requireValidStay(checkIn, checkOut, guests, rooms);
    }
}
