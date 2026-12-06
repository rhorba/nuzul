package ma.nuzul.search;

import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.createHotel;
import static ma.nuzul.support.AdminApi.createRoomType;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.json;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.StayAvailability;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/**
 * Story 4.3: GET /api/v1/hotels/{id} end to end, anonymous (security, MVC validation, catalog room types, Postgres
 * nights and prices). Catalog, inventory and rates are seeded through the admin APIs on a fresh owner per test.
 * Pages are cached in Redis for 30 s (HotelPageCacheIT shares this context): a test that changes data and then reads the
 * same hotel and stay again gets the cached page, so vary the stay or delete the hotel-page:v1:* keys first.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@Timeout(120)
class HotelPageIT {

    private static final String HOTELS = "/api/v1/hotels/";

    @Autowired
    MockMvc mvc;

    @Autowired
    Clock clock;

    @Autowired
    StayAvailability availability;

    @Autowired
    JdbcTemplate jdbc;

    private final String owner = ownerSub("hotel-page");

    /** A three-night stay, well inside the booking window. */
    private LocalDate checkIn;

    private LocalDate checkOut;

    @BeforeEach
    void setUp() {
        checkIn = LocalDate.now(clock).plusDays(20);
        checkOut = checkIn.plusDays(3);
    }

    @Test
    void anonymousCallerGetsTheHotelAndEveryRoomTypePricedForTheStay() throws Exception {
        String hotel = createHotel(mvc, owner, """
                {"name":"Riad Atlas","city":"Marrakech","address":"12 Derb Sidi","stars":4,"amenities":["wifi","pool"]}
                """);
        String twin = roomType(hotel, "Twin", 2, "2 single beds");
        stockAndPrice(twin, 5, "500.00", "550.50", "600.25"); // 1650.75
        String suite = roomType(hotel, "Suite", 4, null);
        stockAndPrice(suite, 5, "400.10", "400.10", "400.11"); // 1200.31, cheaper
        String single = roomType(hotel, "Single", 1, null);
        stockAndPrice(single, 5, "100.00", "100.00", "100.00"); // too small for two

        String body = mvc.perform(stay(hotel))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hotel.id").value(hotel))
                .andExpect(jsonPath("$.hotel.name").value("Riad Atlas"))
                .andExpect(jsonPath("$.hotel.city").value("Marrakech"))
                .andExpect(jsonPath("$.hotel.address").value("12 Derb Sidi"))
                .andExpect(jsonPath("$.hotel.stars").value(4))
                .andExpect(jsonPath("$.hotel.amenities[0]").value("wifi"))
                .andExpect(jsonPath("$.hotel.amenities[1]").value("pool"))
                .andExpect(jsonPath("$.roomTypes.length()").value(3))
                .andExpect(jsonPath("$.roomTypes[0].roomTypeId").value(suite))
                .andExpect(jsonPath("$.roomTypes[0].name").value("Suite"))
                .andExpect(jsonPath("$.roomTypes[0].capacity").value(4))
                .andExpect(jsonPath("$.roomTypes[0].available").value(true))
                .andExpect(jsonPath("$.roomTypes[0].nights.length()").value(3))
                .andExpect(jsonPath("$.roomTypes[0].nights[0].night").value(checkIn.toString()))
                .andExpect(jsonPath("$.roomTypes[1].roomTypeId").value(twin))
                .andExpect(jsonPath("$.roomTypes[1].bedConfig").value("2 single beds"))
                .andExpect(jsonPath("$.roomTypes[2].roomTypeId").value(single))
                .andExpect(jsonPath("$.roomTypes[2].available").value(false))
                .andExpect(jsonPath("$.roomTypes[2].unavailableReason").value("TOO_SMALL"))
                .andExpect(jsonPath("$.roomTypes[2].nights[0].priceMad").value(100.00))
                .andReturn()
                .getResponse()
                .getContentAsString();

        // Money is a JSON number written from the exact NUMERIC value, scale kept; nulls are explicit.
        assertThat(body)
                .contains("\"bedConfig\":null,\"available\":true,\"unavailableReason\":null,\"stayTotalMad\":1200.31")
                .contains("\"available\":true,\"unavailableReason\":null,\"stayTotalMad\":1650.75")
                .contains("\"unavailableReason\":\"TOO_SMALL\",\"stayTotalMad\":null")
                .contains("{\"night\":\"" + checkIn.plusDays(1) + "\",\"priceMad\":550.50}");
    }

    @Test
    void aSoldOutNightAndAMissingRateNightSellTheRoomTypeOutButStillShowTheRates() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Dar Full\",\"city\":\"Fes\"}");
        String full = roomType(hotel, "A full", 2, null);
        stockAndPrice(full, 5, "200.00", "200.00", "200.00");
        stock(full, checkIn.plusDays(1), 0); // the middle night has no room left
        String unpriced = roomType(hotel, "B unpriced", 2, null);
        stockAndPrice(unpriced, 5, "300.00", "300.00");
        stock(unpriced, checkIn.plusDays(2), 5); // the last night is stocked but has no rate

        mvc.perform(stay(hotel))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hotel.address").doesNotExist())
                .andExpect(jsonPath("$.hotel.stars").doesNotExist())
                .andExpect(jsonPath("$.roomTypes[0].roomTypeId").value(full))
                .andExpect(jsonPath("$.roomTypes[0].available").value(false))
                .andExpect(jsonPath("$.roomTypes[0].unavailableReason").value("SOLD_OUT"))
                .andExpect(jsonPath("$.roomTypes[0].stayTotalMad").doesNotExist())
                .andExpect(jsonPath("$.roomTypes[0].nights[1].priceMad").value(200.00))
                .andExpect(jsonPath("$.roomTypes[1].roomTypeId").value(unpriced))
                .andExpect(jsonPath("$.roomTypes[1].unavailableReason").value("SOLD_OUT"))
                .andExpect(jsonPath("$.roomTypes[1].nights[1].priceMad").value(300.00))
                .andExpect(jsonPath("$.roomTypes[1].nights[2].night")
                        .value(checkIn.plusDays(2).toString()))
                .andExpect(jsonPath("$.roomTypes[1].nights[2].priceMad").doesNotExist());
        assertThat(availability.stayTotals(
                        List.of(UUID.fromString(full), UUID.fromString(unpriced)), checkIn, checkOut, 1))
                .isEmpty();
    }

    @Test
    void totalsEqualStayAvailabilityForTheSameStayAndRooms() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Dar Equal\",\"city\":\"Rabat\"}");
        String a = roomType(hotel, "A", 2, null);
        stockAndPrice(a, 5, "450.50", "300.25", "199.99");
        String b = roomType(hotel, "B", 3, null);
        stockAndPrice(b, 3, "1234.56", "0.01", "999.99");
        String c = roomType(hotel, "C", 2, null);
        stockAndPrice(c, 2, "100.00", "100.00", "100.00"); // only 2 free: sold out for 3 rooms

        for (int rooms : new int[] {1, 2, 3}) {
            String body = mvc.perform(stay(hotel).param("guests", "1").param("rooms", Integer.toString(rooms)))
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString();
            Map<UUID, BigDecimal> expected = availability.stayTotals(
                    List.of(UUID.fromString(a), UUID.fromString(b), UUID.fromString(c)), checkIn, checkOut, rooms);
            List<Map<String, Object>> roomTypes = JsonPath.read(body, "$.roomTypes");
            assertThat(roomTypes).hasSize(3);
            for (Map<String, Object> roomType : roomTypes) {
                UUID id = UUID.fromString((String) roomType.get("roomTypeId"));
                Object total = roomType.get("stayTotalMad");
                if (expected.containsKey(id)) {
                    assertThat(roomType.get("available")).isEqualTo(true);
                    assertThat(new BigDecimal(total.toString())).isEqualByComparingTo(expected.get(id));
                    // Same exact text as the NUMERIC total (scale 2), not a double rendering.
                    assertThat(body)
                            .contains("\"stayTotalMad\":" + expected.get(id).toPlainString());
                } else {
                    assertThat(roomType.get("available")).isEqualTo(false);
                    assertThat(total).isNull();
                }
            }
            assertThat(expected).hasSize(rooms == 3 ? 2 : 3);
        }
    }

    @Test
    void anUnknownOrInactiveHotelIs404HotelNotFound() throws Exception {
        String retired = createHotel(mvc, owner, "{\"name\":\"Retired\",\"city\":\"Tanger\"}");
        jdbc.update("UPDATE hotel SET status = 'INACTIVE' WHERE id = ?::uuid", retired);

        for (String id : List.of(UUID.randomUUID().toString(), retired)) {
            mvc.perform(stay(id))
                    .andExpect(status().isNotFound())
                    .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                    .andExpect(jsonPath("$.code").value("HOTEL_NOT_FOUND"));
        }
    }

    @Test
    void everyInvalidInputIs400ValidationFailed() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Valid\",\"city\":\"Agadir\"}");
        LocalDate today = LocalDate.now(clock);
        String in = checkIn.toString();
        String out = checkOut.toString();
        List<String> invalid = List.of(
                hotel + "?checkOut=" + out, // no checkIn
                hotel + "?checkIn=" + in, // no checkOut
                hotel + "?checkIn=" + in + "&checkOut=" + in, // checkOut not after checkIn
                hotel + "?checkIn=" + out + "&checkOut=" + in,
                hotel + "?checkIn=2026-13-01&checkOut=" + out, // malformed date
                hotel + "?checkIn=" + today.minusDays(1) + "&checkOut=" + today.plusDays(1), // in the past
                hotel + "?checkIn=" + in + "&checkOut=" + checkIn.plusDays(31), // 31 nights
                hotel + "?checkIn=" + today.plusDays(180) + "&checkOut=" + today.plusDays(181), // outside the window
                hotel + "?checkIn=" + in + "&checkOut=" + out + "&guests=0",
                hotel + "?checkIn=" + in + "&checkOut=" + out + "&guests=31",
                hotel + "?checkIn=" + in + "&checkOut=" + out + "&rooms=0",
                hotel + "?checkIn=" + in + "&checkOut=" + out + "&rooms=10",
                hotel + "?checkIn=" + in + "&checkOut=" + out + "&rooms=two", // type mismatch
                "not-a-uuid?checkIn=" + in + "&checkOut=" + out); // malformed id, as on every UUID path

        for (String query : invalid) {
            try {
                mvc.perform(get(HOTELS + query))
                        .andExpect(status().isBadRequest())
                        .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
            } catch (AssertionError e) {
                throw new AssertionError(query + ": " + e.getMessage(), e);
            }
        }
    }

    @Test
    void todayTheLongestStayAndTheLastDayOfTheWindowAreAccepted() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Edges\",\"city\":\"Oujda\"}");
        roomType(hotel, "Double", 2, null);
        LocalDate today = LocalDate.now(clock);
        mvc.perform(get(HOTELS + hotel)
                        .param("checkIn", today.toString())
                        .param("checkOut", today.plusDays(30).toString())
                        .param("guests", "1")
                        .param("rooms", "9"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomTypes[0].nights.length()").value(30))
                .andExpect(jsonPath("$.roomTypes[0].unavailableReason").value("SOLD_OUT"));
        LocalDate lastDay = today.plusDays(179);
        // guests and rooms default to 2 and 1, like search.
        mvc.perform(get(HOTELS + hotel)
                        .param("checkIn", lastDay.toString())
                        .param("checkOut", lastDay.plusDays(1).toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomTypes[0].unavailableReason").value("SOLD_OUT"));
    }

    @Test
    void onlyGetIsOpenToAnonymousCallersAndAuthenticatedCallersMayReadToo() throws Exception {
        String hotel = createHotel(mvc, owner, "{\"name\":\"Open\",\"city\":\"Ifrane\"}");
        mvc.perform(stay(hotel).with(guest())).andExpect(status().isOk());
        mvc.perform(withStay(head(HOTELS + hotel))).andExpect(status().isOk());
        mvc.perform(withStay(get(HOTELS + hotel + "/anything"))).andExpect(status().isUnauthorized());
        mvc.perform(withStay(post(HOTELS + hotel))).andExpect(status().isUnauthorized());
        mvc.perform(withStay(put(HOTELS + hotel))).andExpect(status().isUnauthorized());
        mvc.perform(withStay(delete(HOTELS + hotel))).andExpect(status().isUnauthorized());
    }

    private MockHttpServletRequestBuilder stay(String hotelId) {
        return withStay(get(HOTELS + hotelId));
    }

    private MockHttpServletRequestBuilder withStay(MockHttpServletRequestBuilder request) {
        return request.param("checkIn", checkIn.toString()).param("checkOut", checkOut.toString());
    }

    private String roomType(String hotelId, String name, int capacity, String bedConfig) throws Exception {
        String bed = bedConfig == null ? "" : ",\"bedConfig\":\"" + bedConfig + "\"";
        return createRoomType(mvc, owner, hotelId, "{\"name\":\"" + name + "\",\"capacity\":" + capacity + bed + "}");
    }

    /** Stocks night i of the stay with {@code total} rooms and prices it at {@code prices[i]}, for each price. */
    private void stockAndPrice(String roomTypeId, int total, String... prices) throws Exception {
        String inventory = IntStream.range(0, prices.length)
                .mapToObj(i -> "{\"night\":\"%s\",\"total\":%d}".formatted(checkIn.plusDays(i), total))
                .collect(Collectors.joining(",", "[", "]"));
        String rates = IntStream.range(0, prices.length)
                .mapToObj(i -> "{\"night\":\"%s\",\"priceMad\":\"%s\",\"refundable\":true}"
                        .formatted(checkIn.plusDays(i), prices[i]))
                .collect(Collectors.joining(",", "[", "]"));
        putAdmin(roomTypeId, "inventory", inventory);
        putAdmin(roomTypeId, "rates", rates);
    }

    private void stock(String roomTypeId, LocalDate night, int total) throws Exception {
        putAdmin(roomTypeId, "inventory", "[{\"night\":\"%s\",\"total\":%d}]".formatted(night, total));
    }

    private void putAdmin(String roomTypeId, String resource, String body) throws Exception {
        MockHttpServletRequestBuilder request = json(
                        MockMvcRequestBuilders.put("/api/v1/admin/room-types/" + roomTypeId + "/" + resource), body)
                .with(admin(owner));
        mvc.perform(request).andExpect(status().isNoContent());
    }
}
