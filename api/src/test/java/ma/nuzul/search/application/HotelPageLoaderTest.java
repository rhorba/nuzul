package ma.nuzul.search.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.PublicHotel;
import ma.nuzul.catalog.PublicHotels;
import ma.nuzul.catalog.PublicRoomType;
import ma.nuzul.inventory.StayNight;
import ma.nuzul.inventory.StayNights;
import ma.nuzul.search.application.HotelPage.NightPrice;
import ma.nuzul.search.application.HotelPage.RoomTypeOffer;
import ma.nuzul.search.application.HotelPage.UnavailableReason;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** Story 4.3: the loader's availability rules, totals and ordering over catalog room types and inventory nights. */
class HotelPageLoaderTest {

    private static final LocalDate CHECK_IN = LocalDate.of(2026, 12, 10);
    private static final LocalDate CHECK_OUT = LocalDate.of(2026, 12, 13); // 3 nights

    private final FakeHotels hotels = new FakeHotels();
    private final FakeNights nights = new FakeNights();
    private final HotelPageLoader loader = new HotelPageLoader(hotels, nights);

    private final UUID hotelId = UUID.randomUUID();

    @Test
    void anAvailableRoomTypeIsPricedPerNightAndInTotalExactly() {
        UUID twin = id(1);
        hotel(new PublicRoomType(twin, "Twin", 2, "2 single beds"));
        nights.put(twin, night(0, "450.50", 5), night(1, "300.25", 2), night(2, "199.99", 2));

        HotelPage page = loader.load(stay(4, 2));

        assertThat(page.id()).isEqualTo(hotelId);
        assertThat(page.name()).isEqualTo("Riad");
        assertThat(page.city()).isEqualTo("Marrakech");
        assertThat(page.address()).isEqualTo("1 Derb");
        assertThat(page.stars()).isEqualTo(4);
        assertThat(page.amenities()).containsExactly("wifi");
        assertThat(page.photos()).containsExactly("http://cdn.test/hotels/1.png", "http://cdn.test/hotels/2.jpg");
        RoomTypeOffer offer = page.roomTypes().getFirst();
        assertThat(offer.roomTypeId()).isEqualTo(twin);
        assertThat(offer.name()).isEqualTo("Twin");
        assertThat(offer.capacity()).isEqualTo(2);
        assertThat(offer.bedConfig()).isEqualTo("2 single beds");
        assertThat(offer.available()).isTrue();
        assertThat(offer.unavailableReason()).isNull();
        // (450.50 + 300.25 + 199.99) * 2, scale kept
        assertThat(offer.stayTotalMad()).isEqualTo(new BigDecimal("1901.48"));
        assertThat(offer.nights())
                .containsExactly(
                        new NightPrice(CHECK_IN, new BigDecimal("450.50")),
                        new NightPrice(CHECK_IN.plusDays(1), new BigDecimal("300.25")),
                        new NightPrice(CHECK_IN.plusDays(2), new BigDecimal("199.99")));
        assertThat(nights.calls).containsExactly(List.of(twin));
    }

    @Test
    void capacityTimesRoomsMustCoverThePartyOrTheRoomTypeIsTooSmallEvenWhenFree() {
        UUID single = id(1);
        hotel(new PublicRoomType(single, "Single", 1, null));
        nights.put(single, night(0, "100.00", 9), night(1, "100.00", 9), night(2, "100.00", 9));

        RoomTypeOffer tooSmall = loader.load(stay(2, 1)).roomTypes().getFirst();
        assertThat(tooSmall.available()).isFalse();
        assertThat(tooSmall.unavailableReason()).isEqualTo(UnavailableReason.TOO_SMALL);
        assertThat(tooSmall.stayTotalMad()).isNull();
        // The breakdown still renders.
        assertThat(tooSmall.nights()).extracting(NightPrice::priceMad).doesNotContainNull();

        // Two singles take two guests.
        assertThat(loader.load(stay(2, 2)).roomTypes().getFirst().available()).isTrue();
    }

    @Test
    void tooSmallWinsOverSoldOut() {
        UUID single = id(1);
        hotel(new PublicRoomType(single, "Single", 1, null));
        nights.put(single, night(0, "100.00", 0), night(1, "100.00", 0), night(2, "100.00", 0));

        assertThat(loader.load(stay(3, 1)).roomTypes().getFirst().unavailableReason())
                .isEqualTo(UnavailableReason.TOO_SMALL);
    }

    @Test
    void aNightWithTooFewFreeRoomsNoInventoryOrNoRateSellsTheRoomTypeOut() {
        UUID fewFree = id(1);
        UUID noInventory = id(2);
        UUID noRate = id(3);
        UUID justEnough = id(4);
        hotel(
                new PublicRoomType(fewFree, "A few free", 2, null),
                new PublicRoomType(noInventory, "B no inventory", 2, null),
                new PublicRoomType(noRate, "C no rate", 2, null),
                new PublicRoomType(justEnough, "D just enough", 2, null));
        nights.put(fewFree, night(0, "100.00", 2), night(1, "100.00", 1), night(2, "100.00", 2));
        nights.put(noInventory, night(0, "100.00", 2), night(1, "100.00", null), night(2, "100.00", 2));
        nights.put(noRate, night(0, "100.00", 2), night(1, null, 2), night(2, "100.00", 2));
        nights.put(justEnough, night(0, "100.00", 2), night(1, "100.00", 2), night(2, "100.00", 2));

        List<RoomTypeOffer> offers = loader.load(stay(2, 2)).roomTypes();

        assertThat(offers)
                .extracting(
                        RoomTypeOffer::roomTypeId,
                        RoomTypeOffer::available,
                        RoomTypeOffer::unavailableReason,
                        RoomTypeOffer::stayTotalMad)
                .containsExactly(
                        tuple(justEnough, true, null, new BigDecimal("600.00")),
                        tuple(fewFree, false, UnavailableReason.SOLD_OUT, null),
                        tuple(noInventory, false, UnavailableReason.SOLD_OUT, null),
                        tuple(noRate, false, UnavailableReason.SOLD_OUT, null));
        // A sold-out night with a rate still shows its price; a night without a rate shows null.
        assertThat(offers.get(1).nights()).extracting(NightPrice::priceMad).doesNotContainNull();
        assertThat(offers.get(3).nights().get(1).priceMad()).isNull();
    }

    @Test
    void noNightsAtAllIsSoldOutRatherThanFree() {
        UUID broken = id(1);
        hotel(new PublicRoomType(broken, "Broken", 2, null));

        RoomTypeOffer offer = loader.load(stay(2, 1)).roomTypes().getFirst();

        assertThat(offer.unavailableReason()).isEqualTo(UnavailableReason.SOLD_OUT);
        assertThat(offer.nights()).isEmpty();
    }

    @Test
    void availableRoomTypesComeFirstCheapestFirstThenUnavailableOnesByName() {
        UUID dearer = id(1);
        UUID cheaper = id(2);
        UUID tieZeta = id(3);
        UUID tieAlpha = id(4);
        UUID soldOutB = id(5);
        UUID tooSmallA = id(6);
        hotel(
                new PublicRoomType(dearer, "Dearer", 2, null),
                new PublicRoomType(soldOutB, "B sold out", 2, null),
                new PublicRoomType(cheaper, "Zz cheaper", 2, null),
                new PublicRoomType(tooSmallA, "A too small", 1, null),
                new PublicRoomType(tieZeta, "Zeta", 2, null),
                new PublicRoomType(tieAlpha, "Alpha", 2, null));
        nights.put(dearer, night(0, "900.00", 1), night(1, "900.00", 1), night(2, "900.00", 1));
        nights.put(cheaper, night(0, "100.00", 1), night(1, "100.00", 1), night(2, "100.00", 1));
        nights.put(tieZeta, night(0, "500.00", 1), night(1, "500.00", 1), night(2, "500.00", 1));
        nights.put(tieAlpha, night(0, "500.0", 1), night(1, "500.00", 1), night(2, "500.00", 1));
        nights.put(soldOutB, night(0, "1.00", 0), night(1, "1.00", 0), night(2, "1.00", 0));
        nights.put(tooSmallA, night(0, "1.00", 1), night(1, "1.00", 1), night(2, "1.00", 1));

        assertThat(loader.load(stay(2, 1)).roomTypes())
                .extracting(RoomTypeOffer::roomTypeId)
                .containsExactly(cheaper, tieAlpha, tieZeta, dearer, tooSmallA, soldOutB);
    }

    @Test
    void sameNameUnavailableRoomTypesAreOrderedById() {
        UUID second = id(2);
        UUID first = id(1);
        hotel(new PublicRoomType(second, "Same", 9, null), new PublicRoomType(first, "Same", 9, null));

        assertThat(loader.load(stay(2, 1)).roomTypes())
                .extracting(RoomTypeOffer::roomTypeId)
                .containsExactly(first, second);
    }

    @Test
    void aHotelWithoutRoomTypesIsAnEmptyPage() {
        hotel();

        assertThat(loader.load(stay(2, 1)).roomTypes()).isEmpty();
    }

    @Test
    void anUnknownOrInactiveHotelIsNotFoundAndNoNightIsRead() {
        assertThatThrownBy(() -> loader.load(stay(2, 1)))
                .isInstanceOf(NotFoundException.class)
                .satisfies(e -> assertThat(((NotFoundException) e).code()).isEqualTo("HOTEL_NOT_FOUND"));
        assertThat(nights.calls).isEmpty();
    }

    @Test
    void theStayIsValidatedLikeSearch() {
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_IN, 2, 1))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("checkOut must be after checkIn");
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_IN.plusDays(31), 2, 1))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("a stay is at most 30 nights");
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_OUT, 0, 1))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("guests must be between 1 and 30");
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_OUT, 31, 9))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("guests must be between 1 and 30");
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_OUT, 2, 0))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("rooms must be between 1 and 9");
        assertThatThrownBy(() -> new HotelStay(hotelId, CHECK_IN, CHECK_OUT, 2, 10))
                .isInstanceOf(DomainValidationException.class);
        assertThatThrownBy(() -> new HotelStay(null, CHECK_IN, CHECK_OUT, 2, 1))
                .isInstanceOf(NullPointerException.class);
        assertThat(new HotelStay(hotelId, CHECK_IN, CHECK_IN.plusDays(30), 1, 9).rooms())
                .isEqualTo(9);
    }

    private void hotel(PublicRoomType... roomTypes) {
        hotels.hotel = new PublicHotel(
                hotelId,
                "Riad",
                "Marrakech",
                "1 Derb",
                4,
                List.of("wifi"),
                List.of(roomTypes),
                List.of("http://cdn.test/hotels/1.png", "http://cdn.test/hotels/2.jpg"));
    }

    private HotelStay stay(int guests, int rooms) {
        return new HotelStay(hotelId, CHECK_IN, CHECK_OUT, guests, rooms);
    }

    private static StayNight night(int i, @Nullable String price, @Nullable Integer free) {
        return new StayNight(CHECK_IN.plusDays(i), price == null ? null : new BigDecimal(price), free);
    }

    private static UUID id(int n) {
        return new UUID(0, n);
    }

    private final class FakeHotels implements PublicHotels {
        @Nullable
        PublicHotel hotel;

        @Override
        public Optional<PublicHotel> findActive(UUID id) {
            return Optional.ofNullable(hotel).filter(h -> h.id().equals(id));
        }
    }

    private static final class FakeNights implements StayNights {
        final Map<UUID, List<StayNight>> byRoomType = new HashMap<>();
        final List<List<UUID>> calls = new ArrayList<>();

        void put(UUID roomTypeId, StayNight... nights) {
            byRoomType.put(roomTypeId, List.of(nights));
        }

        @Override
        public Map<UUID, List<StayNight>> byNight(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut) {
            calls.add(List.copyOf(roomTypeIds));
            var result = new HashMap<UUID, List<StayNight>>();
            roomTypeIds.forEach(id -> result.put(id, byRoomType.getOrDefault(id, List.of())));
            return result;
        }
    }
}
