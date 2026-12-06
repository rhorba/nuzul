package ma.nuzul.reservation;

import static ma.nuzul.inventory.ReserveFixtures.night;
import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.createHotel;
import static ma.nuzul.support.AdminApi.createRoomType;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.json;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Story 4.4: GET /api/v1/reservations/{id} end to end. The hotel and room type are created through the admin API, the
 * stock and rates with plain JDBC, the hold and the confirm through the guest API (the fake provider approves every
 * token but those ending 0002).
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ReservationDetailIT {

    private static final String RESERVATIONS = "/api/v1/reservations/";

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private final String owner = ownerSub("detail-owner");
    private final String guestSub = "guest-" + UUID.randomUUID();
    private String hotelId;
    private String roomTypeId;

    /** A real hold through the API: 2 nights at 700.25 and 699.50, 2 rooms (total 2799.50), default rates (48 h). */
    private String hold() throws Exception {
        hotelId = createHotel(mvc, owner, "{\"name\":\"Riad Atlas\",\"city\":\"Marrakech\"}");
        roomTypeId = createRoomType(mvc, owner, hotelId, "{\"name\":\"Suite Medina\",\"capacity\":2}");
        var fx = new ReserveFixtures(jdbc);
        fx.inventory(UUID.fromString(roomTypeId), night(0), 3, 0);
        fx.rate(UUID.fromString(roomTypeId), night(0), "700.25");
        fx.inventory(UUID.fromString(roomTypeId), night(1), 3, 0);
        fx.rate(UUID.fromString(roomTypeId), night(1), "699.50");
        String body = mvc.perform(json(post("/api/v1/reservations"), """
                                {"roomTypeId":"%s","checkIn":"%s","checkOut":"%s","rooms":2}
                                """.formatted(roomTypeId, night(0), night(2)))
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .with(guest(guestSub)))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString();
        return JsonPath.read(body, "$.id");
    }

    private ResultActions view(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request);
    }

    private ResultActions viewAs(String id, String sub) throws Exception {
        return view(get(RESERVATIONS + id).with(guest(sub)));
    }

    @Test
    void theOwnerGetsEveryFieldWithTheExactTotal() throws Exception {
        String id = hold();
        Instant storedExpiry = jdbc.queryForObject(
                        "SELECT hold_expires_at FROM reservation WHERE id = ?::uuid", java.sql.Timestamp.class, id)
                .toInstant();
        Instant freeUntil = night(0).atStartOfDay(ZoneId.of("Africa/Casablanca"))
                .minusHours(48)
                .toInstant();

        String body = viewAs(id, guestSub)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.status").value("HELD"))
                .andExpect(jsonPath("$.checkIn").value(night(0).toString()))
                .andExpect(jsonPath("$.checkOut").value(night(2).toString()))
                .andExpect(jsonPath("$.rooms").value(2))
                .andExpect(jsonPath("$.cancellation.refundable").value(true))
                .andExpect(jsonPath("$.roomType.id").value(roomTypeId))
                .andExpect(jsonPath("$.roomType.name").value("Suite Medina"))
                .andExpect(jsonPath("$.hotel.id").value(hotelId))
                .andExpect(jsonPath("$.hotel.name").value("Riad Atlas"))
                .andExpect(jsonPath("$.hotel.city").value("Marrakech"))
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(body).as("exact NUMERIC, scale kept, like the hold response").contains("\"totalMad\":2799.50");
        assertThat(Instant.parse(JsonPath.read(body, "$.holdExpiresAt"))).isEqualTo(storedExpiry);
        assertThat(Instant.parse(JsonPath.read(body, "$.cancellation.freeUntil")))
                .isEqualTo(freeUntil);
    }

    @Test
    void aConfirmedReservationReadsConfirmedAndKeepsItsHoldExpiry() throws Exception {
        String id = hold();
        mvc.perform(json(post(RESERVATIONS + id + "/confirm"), "{\"paymentToken\":\"tok_visa_0002\"}")
                        .with(guest(guestSub)))
                .andExpect(status().isPaymentRequired());
        String held = viewAs(id, guestSub)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("HELD"))
                .andReturn()
                .getResponse()
                .getContentAsString();
        String expiry = JsonPath.read(held, "$.holdExpiresAt");

        mvc.perform(json(post(RESERVATIONS + id + "/confirm"), "{\"paymentToken\":\"tok_visa_4242\"}")
                        .with(guest(guestSub)))
                .andExpect(status().isOk());

        viewAs(id, guestSub)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.holdExpiresAt").value(expiry));
    }

    @Test
    void aHoldPastItsExpiryIsReturnedAsStored() throws Exception {
        String id = hold();
        jdbc.update("UPDATE reservation SET hold_expires_at = now() - interval '1 minute' WHERE id = ?::uuid", id);

        viewAs(id, guestSub)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("HELD"));
    }

    @Test
    void anotherGuestsReservationAndAnUnknownIdAreTheSame404() throws Exception {
        String id = hold();

        String intruder = viewAs(id, "intruder-" + UUID.randomUUID())
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("RESERVATION_NOT_FOUND"))
                .andReturn()
                .getResponse()
                .getContentAsString();
        assertThat(intruder).doesNotContain("Riad Atlas", "Suite Medina", "2799", roomTypeId, hotelId);

        viewAs(UUID.randomUUID().toString(), guestSub)
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("RESERVATION_NOT_FOUND"));
    }

    @Test
    void anonymousIs401AnAdminTokenIs403AndAMalformedIdIs400() throws Exception {
        String id = hold();

        view(get(RESERVATIONS + id)).andExpect(status().isUnauthorized());
        view(get(RESERVATIONS + id).with(admin(owner))).andExpect(status().isForbidden());
        viewAs("not-a-uuid", guestSub).andExpect(status().isBadRequest());
    }

    @Test
    void aRetiredHotelsReservationStillShowsItsNames() throws Exception {
        String id = hold();
        new ReserveFixtures(jdbc).deactivateHotelOf(UUID.fromString(roomTypeId));

        viewAs(id, guestSub)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomType.name").value("Suite Medina"))
                .andExpect(jsonPath("$.hotel.name").value("Riad Atlas"))
                .andExpect(jsonPath("$.hotel.city").value("Marrakech"));
    }
}
