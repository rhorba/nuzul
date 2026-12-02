package ma.nuzul.search.application;

/** In-port: the public hotel page with live availability and exact prices for a stay (story 4.3). */
public interface HotelPageUseCase {

    /**
     * The ACTIVE hotel and all its room types, each marked available or why not, priced per night and in total.
     *
     * @throws ma.nuzul.shared.error.NotFoundException HOTEL_NOT_FOUND when the hotel is unknown or INACTIVE
     */
    HotelPage hotelPage(HotelStay stay);
}
