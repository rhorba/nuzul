package ma.nuzul.search.application;

import java.util.Optional;

/**
 * Out-port: a short-lived copy of computed hotel pages (story 4.3). Never authoritative: a page may be up to the
 * adapter's TTL stale (availability included, the hold's conditional UPDATE is what guards booking), and every failure
 * of the cache itself is a miss or a dropped write, never an error to the caller.
 */
public interface HotelPageCache {

    /** The page stored for exactly this stay, or empty on a miss, an unreadable value or any cache failure. */
    Optional<HotelPage> get(HotelStay stay);

    /** Stores the page for exactly this stay; a failure is logged and swallowed. */
    void put(HotelStay stay, HotelPage page);
}
