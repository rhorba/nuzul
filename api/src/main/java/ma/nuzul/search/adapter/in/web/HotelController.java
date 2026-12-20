package ma.nuzul.search.adapter.in.web;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.search.application.HotelPage;
import ma.nuzul.search.application.HotelPageUseCase;
import ma.nuzul.search.application.HotelStay;
import ma.nuzul.search.application.SearchCriteria;
import org.jspecify.annotations.Nullable;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public hotel page (story 4.3), open to anonymous callers for GET only. The stay is validated like search's: every
 * invalid input is a 400 {@code VALIDATION_FAILED} (a malformed id included, as on every other UUID path), and an
 * unknown or INACTIVE hotel is a 404 {@code HOTEL_NOT_FOUND}.
 */
@RestController
@RequestMapping("/api/v1/hotels")
class HotelController {

    private final HotelPageUseCase hotelPage;
    private final Clock clock;

    HotelController(HotelPageUseCase hotelPage, Clock clock) {
        this.hotelPage = hotelPage;
        this.clock = clock;
    }

    /** {@code checkIn} may be today (in the application time zone), not earlier, and must fall in the booking window. */
    @GetMapping("/{id}")
    HotelPageResponse hotel(
            @PathVariable UUID id,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkIn,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkOut,
            @RequestParam(defaultValue = "2") @Min(1) @Max(SearchCriteria.MAX_GUESTS) int guests,
            @RequestParam(defaultValue = "1") @Min(1) @Max(SearchCriteria.MAX_ROOMS) int rooms) {
        CheckInDate.requireBookable(checkIn, clock);
        return HotelPageResponse.from(hotelPage.hotelPage(new HotelStay(id, checkIn, checkOut, guests, rooms)));
    }

    record HotelPageResponse(HotelPageHotel hotel, List<HotelPageRoomType> roomTypes) {

        static HotelPageResponse from(HotelPage page) {
            return new HotelPageResponse(
                    new HotelPageHotel(
                            page.id(),
                            page.name(),
                            page.city(),
                            page.address(),
                            page.stars(),
                            page.amenities(),
                            page.photos()),
                    page.roomTypes().stream().map(HotelPageRoomType::from).toList());
        }
    }

    record HotelPageHotel(
            UUID id,
            String name,
            String city,
            @Nullable String address,
            @Nullable Integer stars,
            List<String> amenities,
            List<String> photos) {}

    record HotelPageRoomType(
            UUID roomTypeId,
            String name,
            int capacity,
            @Nullable String bedConfig,
            boolean available,
            HotelPage.@Nullable UnavailableReason unavailableReason,
            @Nullable BigDecimal stayTotalMad,
            List<HotelPageNight> nights) {

        static HotelPageRoomType from(HotelPage.RoomTypeOffer offer) {
            return new HotelPageRoomType(
                    offer.roomTypeId(),
                    offer.name(),
                    offer.capacity(),
                    offer.bedConfig(),
                    offer.available(),
                    offer.unavailableReason(),
                    offer.stayTotalMad(),
                    offer.nights().stream()
                            .map(n -> new HotelPageNight(n.night(), n.priceMad()))
                            .toList());
        }
    }

    record HotelPageNight(LocalDate night, @Nullable BigDecimal priceMad) {}
}
