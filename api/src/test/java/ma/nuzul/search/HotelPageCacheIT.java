package ma.nuzul.search;

import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.createHotel;
import static ma.nuzul.support.AdminApi.createRoomType;
import static ma.nuzul.support.AdminApi.json;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.LocalDate;
import java.util.concurrent.TimeUnit;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.search.application.HotelPageUseCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Story 4.3: the hotel page is served from Redis for 30 s, even when Postgres has changed meanwhile (stale by design:
 * the hold's conditional UPDATE guards booking). {@link HotelPageCacheRedisDownIT} runs the same tests with Redis
 * unreachable: every request then reads Postgres and still answers 200.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@Timeout(120)
class HotelPageCacheIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    Clock clock;

    @Autowired
    StringRedisTemplate redis;

    @Autowired
    HotelPageUseCase hotelPage;

    private final String owner = ownerSub("hotel-page-cache");

    private LocalDate checkIn;

    boolean redisUp() {
        return true;
    }

    @BeforeEach
    void setUp() {
        checkIn = LocalDate.now(clock).plusDays(20);
    }

    @Test
    void aSecondRequestWithinTheTtlIsTheFirstAnswerEvenAfterPostgresChanged() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Riad Cache\",\"city\":\"Marrakech\"}");
        String roomType = createRoomType(mvc, owner, hotel, "{\"name\":\"Double\",\"capacity\":2}");
        putAdmin(roomType, "inventory", "[{\"night\":\"%s\",\"total\":5}]".formatted(checkIn));
        putAdmin(roomType, "rates", rate("450.00"));

        String first = page(hotel)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomTypes[0].available").value(true))
                .andReturn()
                .getResponse()
                .getContentAsString();
        assertThat(first).contains("\"stayTotalMad\":450.00");

        // Sell the night out and reprice it: Postgres now says SOLD_OUT at 999.99.
        putAdmin(roomType, "inventory", "[{\"night\":\"%s\",\"total\":0}]".formatted(checkIn));
        putAdmin(roomType, "rates", rate("999.99"));

        String second =
                page(hotel).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        if (redisUp()) {
            assertThat(second).as("served from Redis, Postgres not read").isEqualTo(first);
            String key = "hotel-page:v1:%s:%s:%s:2:1".formatted(hotel, checkIn, checkIn.plusDays(1));
            assertThat(redis.hasKey(key)).isTrue();
            assertThat(redis.getExpire(key, TimeUnit.MILLISECONDS)).isBetween(20_000L, 30_000L);
        } else {
            assertThat(second)
                    .as("no cache: Postgres answers every time")
                    .contains("\"unavailableReason\":\"SOLD_OUT\"")
                    .contains("\"priceMad\":999.99");
        }
    }

    @Test
    void anotherStayOfTheSameHotelIsAnotherEntry() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Dar Keys\",\"city\":\"Fes\"}");
        String roomType = createRoomType(mvc, owner, hotel, "{\"name\":\"Double\",\"capacity\":2}");
        putAdmin(roomType, "inventory", "[{\"night\":\"%s\",\"total\":5}]".formatted(checkIn));
        putAdmin(roomType, "rates", rate("300.00"));

        page(hotel).andExpect(jsonPath("$.roomTypes[0].stayTotalMad").value(300.00));
        mvc.perform(get("/api/v1/hotels/" + hotel)
                        .param("checkIn", checkIn.toString())
                        .param("checkOut", checkIn.plusDays(1).toString())
                        .param("guests", "2")
                        .param("rooms", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomTypes[0].stayTotalMad").value(600.00));
    }

    @Test
    void anUnknownHotelIs404AndIsNotCached() throws Exception {
        String unknown = "00000000-0000-0000-0000-00000000dead";

        page(unknown).andExpect(status().isNotFound());

        assertThat(redisKeys(unknown)).isZero();
    }

    @Test
    void theUseCaseBeanIsNotATransactionalProxySoAHitOpensNoTransaction() {
        assertThat(AopUtils.isAopProxy(hotelPage)).isFalse();
    }

    private ResultActions page(String hotelId) throws Exception {
        return mvc.perform(get("/api/v1/hotels/" + hotelId)
                .param("checkIn", checkIn.toString())
                .param("checkOut", checkIn.plusDays(1).toString()));
    }

    private String rate(String price) {
        return "[{\"night\":\"%s\",\"priceMad\":\"%s\",\"refundable\":true}]".formatted(checkIn, price);
    }

    private long redisKeys(String hotelId) {
        try {
            var keys = redis.keys("hotel-page:v1:" + hotelId + ":*");
            return keys == null ? 0 : keys.size();
        } catch (RuntimeException e) {
            return 0;
        }
    }

    private void putAdmin(String roomTypeId, String resource, String body) throws Exception {
        MockHttpServletRequestBuilder request = json(
                        put("/api/v1/admin/room-types/" + roomTypeId + "/" + resource), body)
                .with(admin(owner));
        mvc.perform(request).andExpect(status().isNoContent());
    }
}
