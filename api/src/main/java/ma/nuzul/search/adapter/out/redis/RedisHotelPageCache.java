package ma.nuzul.search.adapter.out.redis;

import java.time.Duration;
import java.util.Optional;
import ma.nuzul.search.application.HotelPage;
import ma.nuzul.search.application.HotelPageCache;
import ma.nuzul.search.application.HotelStay;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code hotel-page:v1:{hotelId}:{checkIn}:{checkOut}:{guests}:{rooms}} → {@code v1|} + the {@link HotelPage} as
 * JSON, expiring after 30 s (story 4.3). JSON rather than a flat line: the page is nested and its names are free text.
 *
 * <p>The mapper is this adapter's own, not the application's, so the wire format does not move with
 * {@code spring.jackson.*} settings. BigDecimal is written with {@code toString()} and read back from the exact text,
 * so the scale survives (450.00 stays 450.00). Reading is strict: an unknown or missing field, a wrong type or an
 * unknown enum constant makes the value unreadable, and an unreadable value or any Redis failure is a miss. That is
 * also why adding {@code photos} (story 5.3) kept the {@value #VERSION} prefix: a page cached before it lacks the
 * field, so it reads as a miss and is recomputed, and no such page outlives the TTL after a deploy.
 */
@Component
class RedisHotelPageCache implements HotelPageCache {

    static final Duration TTL = Duration.ofSeconds(30);
    static final String VERSION = "v1";

    private static final String PREFIX = VERSION + "|";
    private static final Logger log = LoggerFactory.getLogger(RedisHotelPageCache.class);
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    private final StringRedisTemplate redis;

    RedisHotelPageCache(StringRedisTemplate redis) {
        this.redis = redis;
    }

    static String key(HotelStay stay) {
        return String.join(
                ":",
                "hotel-page",
                VERSION,
                stay.hotelId().toString(),
                stay.checkIn().toString(),
                stay.checkOut().toString(),
                Integer.toString(stay.guests()),
                Integer.toString(stay.rooms()));
    }

    @Override
    public Optional<HotelPage> get(HotelStay stay) {
        try {
            String value = redis.opsForValue().get(key(stay));
            return value == null ? Optional.empty() : decode(value);
        } catch (RuntimeException e) {
            log.warn("Hotel page cache read failed, falling back to Postgres: {}", e.toString());
            return Optional.empty();
        }
    }

    @Override
    public void put(HotelStay stay, HotelPage page) {
        try {
            redis.opsForValue().set(key(stay), encode(page), TTL);
        } catch (RuntimeException e) {
            log.warn("Hotel page cache write failed, the page is served uncached: {}", e.toString());
        }
    }

    static String encode(HotelPage page) {
        return PREFIX + JSON.writeValueAsString(page);
    }

    /** Anything unreadable (another version, a corrupt value) is a miss: Postgres answers instead. */
    static Optional<HotelPage> decode(String value) {
        if (!value.startsWith(PREFIX)) {
            return Optional.empty();
        }
        try {
            return Optional.ofNullable(JSON.readValue(value.substring(PREFIX.length()), HotelPage.class));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
