package ma.nuzul.search.application;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.catalog.PublicHotel;
import ma.nuzul.catalog.PublicHotels;
import ma.nuzul.catalog.PublicRoomType;
import ma.nuzul.inventory.StayNight;
import ma.nuzul.inventory.StayNights;
import ma.nuzul.search.application.HotelPage.NightPrice;
import ma.nuzul.search.application.HotelPage.RoomTypeOffer;
import ma.nuzul.search.application.HotelPage.UnavailableReason;
import ma.nuzul.shared.error.NotFoundException;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Computes the public hotel page from Postgres (story 4.3): the hotel and its room types from {@link PublicHotels},
 * then every night of the stay for all of them in one {@link StayNights} call, in one read-only transaction.
 * {@link HotelPageService} calls it only on a cache miss, so a hit never opens a transaction.
 *
 * <ul>
 *   <li>A room type is TOO_SMALL when it fails the party rule search uses ({@link PartyFit}).
 *   <li>Otherwise it is SOLD_OUT when any night lacks an inventory row, a rate, or {@code rooms} free rooms: the rule
 *       of {@link ma.nuzul.inventory.StayAvailability#stayTotals}.
 *   <li>Otherwise it is available, and its total is the sum of the nightly prices times {@code rooms}, exact
 *       BigDecimal: what {@code stayTotals} returns for it.
 * </ul>
 */
@Component
@Transactional(readOnly = true)
class HotelPageLoader {

    static final String HOTEL_NOT_FOUND = "HOTEL_NOT_FOUND";

    /** Available first, cheapest first; then by name and id, so the order is total. */
    private static final Comparator<RoomTypeOffer> ORDER = Comparator.comparing(
                    RoomTypeOffer::stayTotalMad, Comparator.nullsLast(Comparator.<BigDecimal>naturalOrder()))
            .thenComparing(RoomTypeOffer::name)
            .thenComparing(RoomTypeOffer::roomTypeId);

    private final PublicHotels hotels;
    private final StayNights stayNights;

    HotelPageLoader(PublicHotels hotels, StayNights stayNights) {
        this.hotels = hotels;
        this.stayNights = stayNights;
    }

    /** See {@link HotelPageUseCase#hotelPage}. */
    public HotelPage load(HotelStay stay) {
        PublicHotel hotel = hotels.findActive(stay.hotelId())
                .orElseThrow(() -> new NotFoundException(HOTEL_NOT_FOUND, "Hotel " + stay.hotelId() + " not found"));
        List<UUID> ids =
                hotel.roomTypes().stream().map(PublicRoomType::roomTypeId).toList();
        Map<UUID, List<StayNight>> nights = stayNights.byNight(ids, stay.checkIn(), stay.checkOut());
        List<RoomTypeOffer> offers = hotel.roomTypes().stream()
                .map(r -> offer(r, nights.getOrDefault(r.roomTypeId(), List.of()), stay))
                .sorted(ORDER)
                .toList();
        return new HotelPage(
                hotel.id(),
                hotel.name(),
                hotel.city(),
                hotel.address(),
                hotel.stars(),
                hotel.amenities(),
                offers,
                hotel.photos());
    }

    private static RoomTypeOffer offer(PublicRoomType roomType, List<StayNight> nights, HotelStay stay) {
        UnavailableReason reason = null;
        BigDecimal total = null;
        if (!PartyFit.fits(roomType.capacity(), stay.rooms(), stay.guests())) {
            reason = UnavailableReason.TOO_SMALL;
        } else {
            total = total(nights, stay.rooms());
            if (total == null) {
                reason = UnavailableReason.SOLD_OUT;
            }
        }
        return new RoomTypeOffer(
                roomType.roomTypeId(),
                roomType.name(),
                roomType.capacity(),
                roomType.bedConfig(),
                reason == null,
                reason,
                total,
                nights.stream()
                        .map(n -> new NightPrice(n.night(), n.priceMad()))
                        .toList());
    }

    /**
     * Sum of the nightly prices times {@code rooms}; null when a night lacks a price or {@code rooms} free rooms, or
     * when no night is known at all (StayNights returns every night, so that only happens on a broken contract).
     */
    private static @Nullable BigDecimal total(List<StayNight> nights, int rooms) {
        if (nights.isEmpty()) {
            return null;
        }
        BigDecimal sum = BigDecimal.ZERO;
        for (StayNight night : nights) {
            BigDecimal price = night.priceMad();
            Integer free = night.free();
            if (price == null || free == null || free < rooms) {
                return null;
            }
            sum = sum.add(price);
        }
        return sum.multiply(BigDecimal.valueOf(rooms));
    }
}
