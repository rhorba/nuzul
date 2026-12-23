package ma.nuzul.search.adapter.out.redis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.search.application.HotelPage;
import ma.nuzul.search.application.HotelPage.NightPrice;
import ma.nuzul.search.application.HotelPage.RoomTypeOffer;
import ma.nuzul.search.application.HotelPage.UnavailableReason;
import ma.nuzul.search.application.HotelStay;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

/** The hotel page cache's key, wire format and fail-open behaviour; HotelPageCacheIT runs it against a real Redis. */
class RedisHotelPageCacheTest {

    private static final LocalDate CHECK_IN = LocalDate.of(2026, 12, 10);
    private static final HotelStay STAY = new HotelStay(new UUID(1, 1), CHECK_IN, CHECK_IN.plusDays(2), 3, 2);

    /** Scales 2, 0, 1 and -1, every nullable field null somewhere, room types deliberately not in id order. */
    private static final HotelPage PAGE = new HotelPage(
            STAY.hotelId(),
            "Riad \"Atlas\" | نزول",
            "Marrakech",
            null,
            null,
            List.of("wifi", "pool"),
            List.of(
                    new RoomTypeOffer(
                            new UUID(0, 9),
                            "Twin",
                            2,
                            "2 single beds",
                            true,
                            null,
                            new BigDecimal("900.00"),
                            List.of(
                                    new NightPrice(CHECK_IN, new BigDecimal("450.00")),
                                    new NightPrice(CHECK_IN.plusDays(1), new BigDecimal("4.5E+2")))),
                    new RoomTypeOffer(
                            new UUID(0, 1),
                            "Suite",
                            4,
                            null,
                            false,
                            UnavailableReason.SOLD_OUT,
                            null,
                            List.of(
                                    new NightPrice(CHECK_IN, new BigDecimal("700")),
                                    new NightPrice(CHECK_IN.plusDays(1), null))),
                    new RoomTypeOffer(
                            new UUID(0, 5),
                            "Single",
                            1,
                            null,
                            false,
                            UnavailableReason.TOO_SMALL,
                            null,
                            List.of(new NightPrice(CHECK_IN, new BigDecimal("100.5")))),
                    new RoomTypeOffer(
                            new UUID(0, 7), "Empty", 2, null, false, UnavailableReason.SOLD_OUT, null, List.of())),
            List.of("http://cdn.test/hotels/a.png", "http://cdn.test/hotels/b.webp"));

    @SuppressWarnings("unchecked")
    private final ValueOperations<String, String> ops = mock(ValueOperations.class);

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final RedisHotelPageCache cache = new RedisHotelPageCache(redis);

    {
        when(redis.opsForValue()).thenReturn(ops);
    }

    @Test
    void theKeyIsVersionedAndCoversEveryInput() {
        assertThat(RedisHotelPageCache.key(STAY))
                .isEqualTo("hotel-page:v1:00000000-0000-0001-0000-000000000001:2026-12-10:2026-12-12:3:2");
        assertThat(RedisHotelPageCache.TTL).isEqualTo(Duration.ofSeconds(30));
    }

    @Test
    void encodeDecodeRoundTripsExactly() {
        String encoded = RedisHotelPageCache.encode(PAGE);
        HotelPage decoded = RedisHotelPageCache.decode(encoded).orElseThrow();

        assertThat(encoded).startsWith("v1|");
        assertThat(decoded).isEqualTo(PAGE);
        // equals() on BigDecimal compares scale too, but be explicit about the money that matters.
        RoomTypeOffer twin = decoded.roomTypes().getFirst();
        assertThat(twin.stayTotalMad()).hasToString("900.00");
        assertThat(twin.nights().get(0).priceMad()).hasToString("450.00");
        assertThat(twin.nights().get(1).priceMad()).isEqualTo(new BigDecimal("4.5E+2"));
        assertThat(decoded.roomTypes().get(1).nights().get(0).priceMad()).hasToString("700");
        assertThat(decoded.roomTypes().get(2).nights().get(0).priceMad()).hasToString("100.5");
        assertThat(decoded.roomTypes())
                .extracting(RoomTypeOffer::roomTypeId)
                .containsExactly(new UUID(0, 9), new UUID(0, 1), new UUID(0, 5), new UUID(0, 7));
        assertThat(decoded.address()).isNull();
        assertThat(decoded.stars()).isNull();
        assertThat(decoded.photos()).containsExactly("http://cdn.test/hotels/a.png", "http://cdn.test/hotels/b.webp");
    }

    /* Story 5.3 added photos under the same v1 prefix: a page cached before then lacks the field and must be a miss. */
    @Test
    void aPageCachedBeforePhotosExistedIsAMiss() {
        String withoutPhotos = RedisHotelPageCache.encode(PAGE)
                .replace(",\"photos\":[\"http://cdn.test/hotels/a.png\",\"http://cdn.test/hotels/b.webp\"]", "");

        assertThat(withoutPhotos).doesNotContain("photos");
        assertThat(RedisHotelPageCache.decode(withoutPhotos)).isEmpty();
    }

    @Test
    void presentOptionalFieldsRoundTripToo() {
        HotelPage rated = new HotelPage(
                PAGE.id(),
                "Dar",
                "Fes",
                "12 Derb Sidi",
                4,
                List.of(),
                List.of(PAGE.roomTypes().getFirst()),
                List.of());

        assertThat(RedisHotelPageCache.decode(RedisHotelPageCache.encode(rated)))
                .contains(rated);
    }

    @Test
    void unreadableValuesAreMisses() {
        String good = RedisHotelPageCache.encode(PAGE);
        String json = good.substring("v1|".length());

        assertThat(RedisHotelPageCache.decode("v2|" + json))
                .as("another version")
                .isEmpty();
        assertThat(RedisHotelPageCache.decode(json)).as("no version").isEmpty();
        assertThat(RedisHotelPageCache.decode("")).isEmpty();
        assertThat(RedisHotelPageCache.decode("v1|")).isEmpty();
        assertThat(RedisHotelPageCache.decode("v1|not json")).isEmpty();
        assertThat(RedisHotelPageCache.decode("v1|null")).isEmpty();
        assertThat(RedisHotelPageCache.decode("v1|[]")).isEmpty();
        assertThat(RedisHotelPageCache.decode(good.substring(0, good.length() - 5)))
                .as("truncated")
                .isEmpty();
        assertThat(RedisHotelPageCache.decode(good.replace("SOLD_OUT", "NOPE")))
                .as("unknown enum")
                .isEmpty();
        assertThat(RedisHotelPageCache.decode(good.replace("\"capacity\":2", "\"capacity\":\"two\"")))
                .isEmpty();
        assertThat(RedisHotelPageCache.decode(good.replaceFirst("\"city\":\"Marrakech\",", "")))
                .as("a missing field")
                .isEmpty();
        assertThat(RedisHotelPageCache.decode(good.replaceFirst("\\{", "{\"extra\":1,")))
                .as("an unknown field")
                .isEmpty();
    }

    @Test
    void writesWithTheKeyAndA30SecondTtl() {
        cache.put(STAY, PAGE);

        verify(ops).set(RedisHotelPageCache.key(STAY), RedisHotelPageCache.encode(PAGE), Duration.ofSeconds(30));
    }

    @Test
    void readsAStoredPageAndMissesOtherwise() {
        when(ops.get(RedisHotelPageCache.key(STAY))).thenReturn(RedisHotelPageCache.encode(PAGE));
        when(ops.get(RedisHotelPageCache.key(new HotelStay(STAY.hotelId(), CHECK_IN, CHECK_IN.plusDays(2), 3, 1))))
                .thenReturn("v1|garbage");

        assertThat(cache.get(STAY)).contains(PAGE);
        assertThat(cache.get(new HotelStay(STAY.hotelId(), CHECK_IN, CHECK_IN.plusDays(2), 2, 2)))
                .isEmpty();
        assertThat(cache.get(new HotelStay(STAY.hotelId(), CHECK_IN, CHECK_IN.plusDays(2), 3, 1)))
                .isEmpty();
    }

    @Test
    void aRedisOutageIsAMissAndADroppedWrite() {
        when(ops.get(anyString())).thenThrow(new RedisConnectionFailureException("down"));
        doThrow(new RedisConnectionFailureException("down"))
                .when(ops)
                .set(anyString(), anyString(), any(Duration.class));

        Logger logger = (Logger) LoggerFactory.getLogger(RedisHotelPageCache.class);
        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        logger.addAppender(logs);
        try {
            assertThat(cache.get(STAY)).isEmpty();
            assertThatNoException().isThrownBy(() -> cache.put(STAY, PAGE));
        } finally {
            logger.detachAppender(logs);
        }

        // One WARN per failure, the exception's toString in the message and no stack trace attached.
        assertThat(logs.list).hasSize(2).allSatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage()).contains("RedisConnectionFailureException: down");
            assertThat(event.getThrowableProxy()).isNull();
        });
    }
}
