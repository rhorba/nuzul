package ma.nuzul.search;

import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.createHotel;
import static ma.nuzul.support.AdminApi.createRoomType;
import static ma.nuzul.support.AdminApi.json;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import com.jayway.jsonpath.JsonPath;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import java.io.IOException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.search.application.HotelIndexSync;
import ma.nuzul.search.application.HotelSearchIndex;
import ma.nuzul.search.application.SearchProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/**
 * Story 3.3: GET /api/v1/search end to end, anonymous (security, MVC validation, Elasticsearch candidates, Postgres
 * prices and availability). Catalog, inventory and rates are seeded through the admin APIs; hotels reach the index
 * through {@link HotelIndexSync} (the indexer is off in tests). Each test searches its own fresh city, so neither
 * other tests' hotels in Postgres nor other classes' documents in the JVM-wide index can show up.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@Timeout(120)
class SearchIT {

    private static final String SEARCH = "/api/v1/search";

    @Autowired
    MockMvc mvc;

    @Autowired
    Clock clock;

    @Autowired
    HotelIndexSync indexSync;

    @Autowired
    HotelSearchIndex index;

    @Autowired
    ElasticsearchClient client;

    @Autowired
    SearchProperties properties;

    @Autowired
    CircuitBreaker searchCircuitBreaker;

    private final String owner = ownerSub("search");
    private final String city = "SearchIT-" + UUID.randomUUID();

    /** A three-night stay, well inside the booking window. */
    private LocalDate checkIn;

    private LocalDate checkOut;

    @BeforeEach
    void setUp() {
        // The Elasticsearch container is JVM-wide: an earlier IT class may have deleted the alias.
        index.ensureAliasExists();
        // The breaker is a bean of the cached context other ITs share: start every test closed.
        searchCircuitBreaker.reset();
        checkIn = LocalDate.now(clock).plusDays(20);
        checkOut = checkIn.plusDays(3);
    }

    @Test
    void anonymousSearchReturnsTheCheapestFittingRoomTypePerHotelWithExactPricesInPriceOrder() throws Exception {
        String riad = hotel("Riad Atlas", 4, "[\"wifi\",\"pool\"]");
        String single = roomType(riad, 1); // cheapest, but too small for two
        stockAndPrice(single, 5, "450.00", "450.00", "450.00");
        String riadDouble = roomType(riad, 2);
        stockAndPrice(riadDouble, 5, "500.00", "550.50", "600.25"); // 1650.75, 550.25 a night
        String suite = roomType(riad, 4);
        stockAndPrice(suite, 5, "900.00", "900.00", "900.00");
        String palace = hotel("Palace Agdal", 5, "[\"spa\"]");
        String palaceDouble = roomType(palace, 2);
        stockAndPrice(palaceDouble, 5, "400.10", "400.10", "400.11"); // 1200.31, 400.1033 -> 400.10
        index(riad, palace);

        String body = mvc.perform(stay())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.degraded").value(false))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].hotelId").value(palace))
                .andExpect(jsonPath("$.items[0].name").value("Palace Agdal"))
                .andExpect(jsonPath("$.items[0].city").value(city))
                .andExpect(jsonPath("$.items[0].stars").value(5))
                .andExpect(jsonPath("$.items[0].amenities[0]").value("spa"))
                .andExpect(jsonPath("$.items[0].roomTypeId").value(palaceDouble))
                .andExpect(jsonPath("$.items[1].hotelId").value(riad))
                .andExpect(jsonPath("$.items[1].roomTypeId").value(riadDouble))
                .andReturn()
                .getResponse()
                .getContentAsString();

        // Money is a JSON number written from the exact NUMERIC value, scale kept.
        assertThat(body)
                .contains("\"roomTypeId\":\"" + palaceDouble + "\",\"stayTotalMad\":1200.31,\"nightlyFromMad\":400.10")
                .contains("\"roomTypeId\":\"" + riadDouble + "\",\"stayTotalMad\":1650.75,\"nightlyFromMad\":550.25");
    }

    @Test
    void aStayWithASoldOutNightAndAPartyTooBigForEveryRoomTypeDropTheHotel() throws Exception {
        String free = hotel("Dar Free", 3, "[]");
        stockAndPrice(roomType(free, 2), 5, "300.00", "300.00", "300.00");
        String soldOut = hotel("Dar Full", 3, "[]");
        String full = roomType(soldOut, 2);
        stockAndPrice(full, 5, "200.00", "200.00", "200.00");
        stock(full, checkIn.plusDays(1), 0); // the middle night has no room left
        String family = hotel("Dar Family", 3, "[]");
        stockAndPrice(roomType(family, 4), 5, "700.00", "700.00", "700.00");
        index(free, soldOut, family);

        assertThat(hotelIds(search(stay()))).containsExactly(free, family);
        assertThat(hotelIds(search(stay().param("guests", "3")))).containsExactly(family);
        assertThat(hotelIds(search(stay().param("guests", "5")))).isEmpty();
        // Two rooms of a double take four guests.
        assertThat(hotelIds(search(stay().param("guests", "4").param("rooms", "2"))))
                .containsExactly(free, family);
    }

    @Test
    void minAndMaxPriceAreExactInclusiveBoundsOnTheNightlyPrice() throws Exception {
        String below = hotel("Below", 4, "[]");
        stockAndPrice(roomType(below, 2), 5, "499.99", "499.99", "499.99");
        String atMin = hotel("At Min", 4, "[]");
        stockAndPrice(roomType(atMin, 2), 5, "500.00", "500.00", "500.00");
        String atMax = hotel("At Max", 4, "[]");
        stockAndPrice(roomType(atMax, 2), 5, "500.01", "500.01", "500.01");
        String above = hotel("Above", 4, "[]");
        stockAndPrice(roomType(above, 2), 5, "500.02", "500.02", "500.02");
        index(below, atMin, atMax, above);

        assertThat(hotelIds(search(stay().param("minPrice", "500").param("maxPrice", "500.01"))))
                .containsExactly(atMin, atMax);
        assertThat(hotelIds(search(stay().param("maxPrice", "500.00")))).containsExactly(below, atMin);
        assertThat(hotelIds(search(stay().param("minPrice", "500.02")))).containsExactly(above);
    }

    @Test
    void minPriceFindsHotelsInRangeOnTheFirstPageBehindMoreCheapHotelsThanAPage() throws Exception {
        // Three hotels with every room below minPrice: more than a page of two, and all cheaper than the rest.
        for (int i = 0; i < 3; i++) {
            String cheap = hotel("Cheap " + i, 3, "[]");
            stockAndPrice(roomType(cheap, 2), 5, "100.00", "120.00", "140.00");
            index(cheap);
        }
        String mixed = hotel("Mixed", 4, "[]");
        stockAndPrice(roomType(mixed, 2), 5, "150.00", "150.00", "150.00"); // its cheapest room: below minPrice
        String mixedSuite = roomType(mixed, 2);
        stockAndPrice(mixedSuite, 5, "450.00", "600.00", "600.00"); // 550.00 a night: in range
        String dear = hotel("Dear", 5, "[]");
        stockAndPrice(roomType(dear, 2), 5, "700.00", "700.00", "700.00");
        index(mixed, dear);

        mvc.perform(stay().param("minPrice", "500").param("page", "0").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.degraded").value(false))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].hotelId").value(mixed))
                .andExpect(jsonPath("$.items[0].roomTypeId").value(mixedSuite))
                .andExpect(jsonPath("$.items[1].hotelId").value(dear))
                .andExpect(jsonPath("$.hasMore").value(false));
    }

    @Test
    void whenTheIndexIsUnavailableTheSearchIsServedFromPostgresMarkedDegraded() throws Exception {
        // Never indexed: only Postgres knows these hotels.
        String zahra = hotel("Zahra", 4, "[]");
        stockAndPrice(roomType(zahra, 2), 5, "300.00", "300.00", "300.00");
        String amal = hotel("Amal", 4, "[]");
        String amalDouble = roomType(amal, 2);
        stockAndPrice(amalDouble, 5, "800.00", "800.00", "800.50");

        searchCircuitBreaker.transitionToForcedOpenState();
        try {
            String body = mvc.perform(stay())
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.degraded").value(true))
                    .andExpect(jsonPath("$.hasMore").value(false))
                    .andReturn()
                    .getResponse()
                    .getContentAsString();

            assertThat(hotelIds(body)).containsExactly(amal, zahra); // by name when degraded
            assertThat(body)
                    .contains(
                            "\"roomTypeId\":\"" + amalDouble + "\",\"stayTotalMad\":2400.50,\"nightlyFromMad\":800.17");
        } finally {
            searchCircuitBreaker.reset();
        }
    }

    @Test
    void everyInvalidInputIs400ValidationFailed() throws Exception {
        LocalDate today = LocalDate.now(clock);
        String in = checkIn.toString();
        String out = checkOut.toString();
        String elevenAmenities =
                IntStream.range(0, 11).mapToObj(i -> "amenities=a" + i).collect(Collectors.joining("&"));
        List<String> invalid = List.of(
                "checkIn=" + in + "&checkOut=" + out, // no city
                "city=&checkIn=" + in + "&checkOut=" + out,
                "city=" + "x".repeat(101) + "&checkIn=" + in + "&checkOut=" + out,
                "city=Marrakech&checkOut=" + out, // no checkIn
                "city=Marrakech&checkIn=" + in + "&checkOut=" + in, // checkOut not after checkIn
                "city=Marrakech&checkIn=" + out + "&checkOut=" + in,
                "city=Marrakech&checkIn=2026-13-01&checkOut=" + out, // malformed date
                "city=Marrakech&checkIn=" + in.replace('-', '/') + "&checkOut=" + out,
                "city=Marrakech&checkIn=" + today.minusDays(1) + "&checkOut=" + today.plusDays(1), // in the past
                "city=Marrakech&checkIn=" + in + "&checkOut=" + checkIn.plusDays(31), // 31 nights
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&guests=0",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&guests=31",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&rooms=0",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&rooms=10",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&rooms=two", // type mismatch
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&size=0",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&size=51",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&page=-1",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&page=200&size=50", // past the result window
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&minPrice=600&maxPrice=500",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&minPrice=-1",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&maxPrice=500.001",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&maxPrice=cheap",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&stars=6",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&stars=4&stars=0",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&stars=4&stars=",
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&stars=,4",
                "city=Marrakech&checkIn=" + LocalDate.now(clock).plusDays(180) + "&checkOut="
                        + LocalDate.now(clock).plusDays(181), // first day outside the booking window
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&" + elevenAmenities,
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&amenities=wifi&amenities=", // a blank one
                "city=Marrakech&checkIn=" + in + "&checkOut=" + out + "&amenities=" + "a".repeat(51));

        for (String query : invalid) {
            try {
                mvc.perform(get(SEARCH + "?" + query))
                        .andExpect(status().isBadRequest())
                        .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
            } catch (AssertionError e) {
                throw new AssertionError("?" + query + ": " + e.getMessage(), e);
            }
        }
    }

    @Test
    void rawValuesPostgresWouldRefuseAre400Too() throws Exception {
        // Sent as raw parameters: a %-escape in a MockMvc URL template is re-encoded and would never reach the app.
        // Without these checks they only fail when degraded (the Postgres fallback): NUL text, an unstorable year.
        String in = checkIn.toString();
        String out = checkOut.toString();
        assertValidationFailed(get(SEARCH)
                .param("city", "Mar\u0000rakech")
                .param("checkIn", in)
                .param("checkOut", out));
        assertValidationFailed(get(SEARCH)
                .param("city", city)
                .param("checkIn", in)
                .param("checkOut", out)
                .param("amenities", "wi\u0001fi"));
        assertValidationFailed(get(SEARCH)
                .param("city", city)
                .param("checkIn", "+5874898-01-01")
                .param("checkOut", "+5874898-01-02"));
    }

    private void assertValidationFailed(MockHttpServletRequestBuilder request) throws Exception {
        mvc.perform(request)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void theLongestStayAndTodayAreAccepted() throws Exception {
        LocalDate today = LocalDate.now(clock);
        mvc.perform(get(SEARCH)
                        .param("city", city)
                        .param("checkIn", today.toString())
                        .param("checkOut", today.plusDays(30).toString())
                        .param("guests", "1")
                        .param("rooms", "9")
                        .param("minPrice", "0")
                        .param("maxPrice", "0")
                        .param("stars", "1", "5")
                        .param("amenities", "wifi")
                        .param("page", "1")
                        .param("size", "50"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(50));
        // The last check-in day inside the booking window, anonymously and over HEAD too.
        LocalDate lastDay = today.plusDays(179);
        mvc.perform(get(SEARCH)
                        .param("city", city)
                        .param("checkIn", lastDay.toString())
                        .param("checkOut", lastDay.plusDays(1).toString()))
                .andExpect(status().isOk());
        mvc.perform(head(SEARCH)
                        .param("city", city)
                        .param("checkIn", lastDay.toString())
                        .param("checkOut", lastDay.plusDays(1).toString()))
                .andExpect(status().isOk());
    }

    @Test
    void onlyGetIsOpenToAnonymousCallers() throws Exception {
        mvc.perform(withStay(post(SEARCH))).andExpect(status().isUnauthorized());
        mvc.perform(withStay(get(SEARCH + "/anything"))).andExpect(status().isUnauthorized());
    }

    private MockHttpServletRequestBuilder stay() {
        return withStay(get(SEARCH));
    }

    private MockHttpServletRequestBuilder withStay(MockHttpServletRequestBuilder request) {
        return request.param("city", city).param("checkIn", checkIn.toString()).param("checkOut", checkOut.toString());
    }

    private String search(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.degraded").value(false))
                .andReturn()
                .getResponse()
                .getContentAsString();
    }

    private static List<String> hotelIds(String body) {
        return JsonPath.read(body, "$.items[*].hotelId");
    }

    private String hotel(String name, int stars, String amenitiesJson) throws Exception {
        return createHotel(mvc, owner, """
                {"name":"%s","city":"%s","stars":%d,"amenities":%s}
                """.formatted(name, city, stars, amenitiesJson));
    }

    private String roomType(String hotelId, int capacity) throws Exception {
        return createRoomType(
                mvc, owner, hotelId, "{\"name\":\"Room for " + capacity + "\",\"capacity\":" + capacity + "}");
    }

    /** Stocks every night of the stay with {@code total} rooms and prices night i at {@code prices[i]}. */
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

    private void index(String... hotelIds) throws IOException {
        for (String hotelId : hotelIds) {
            indexSync.sync(UUID.fromString(hotelId));
        }
        client.indices().refresh(r -> r.index(properties.alias()));
    }
}
