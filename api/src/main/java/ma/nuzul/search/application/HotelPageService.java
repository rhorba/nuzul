package ma.nuzul.search.application;

import org.springframework.stereotype.Service;

/**
 * Cache-aside in front of {@link HotelPageLoader} (story 4.3). Deliberately not transactional: a hit is answered from
 * {@link HotelPageCache} without a database connection, and only a miss enters the loader's read-only transaction.
 * The computed page is stored afterwards; a not-found hotel throws before anything is stored. Pages may be stale for
 * the cache's TTL by design: nothing is invalidated, and the hold's conditional UPDATE is what guards booking. The
 * same holds for photos (story 5.3): a photo confirmed or deleted shows on the page once the cached copy expires.
 */
@Service
class HotelPageService implements HotelPageUseCase {

    private final HotelPageCache cache;
    private final HotelPageLoader loader;

    HotelPageService(HotelPageCache cache, HotelPageLoader loader) {
        this.cache = cache;
        this.loader = loader;
    }

    @Override
    public HotelPage hotelPage(HotelStay stay) {
        return cache.get(stay).orElseGet(() -> {
            HotelPage page = loader.load(stay);
            cache.put(stay, page);
            return page;
        });
    }
}
