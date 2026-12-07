package ma.nuzul.reservation;

import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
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

/**
 * Story 4.5: GET /api/v1/reservations?scope=upcoming|past end to end. Rows are inserted with plain JDBC so every
 * status, date and hold end can be set exactly; each test uses a fresh guest, so no cleanup. "Today" is the date in
 * Africa/Casablanca, as the application's Clock sees it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ReservationListIT {

    private static final String RESERVATIONS = "/api/v1/reservations";
    private static final LocalDate TODAY = LocalDate.now(ZoneId.of("Africa/Casablanca"));
    private static final Instant BASE_CREATED = Instant.parse("2026-01-01T10:00:00Z");

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private final String owner = ownerSub("list-owner");
    private final String guestSub = "guest-" + UUID.randomUUID();
    private UUID roomTypeId;
    private UUID hotelId;
    private int created;

    private void roomType() {
        roomTypeId = new ReserveFixtures(jdbc).roomType(owner);
        hotelId = jdbc.queryForObject("SELECT hotel_id FROM room_type WHERE id = ?", UUID.class, roomTypeId);
    }

    /** A row for {@code sub} from today+{@code in} to today+{@code out}; each insert is created one minute later. */
    private String row(String sub, String status, int in, int out, Instant holdExpiresAt) {
        if (roomTypeId == null) {
            roomType();
        }
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO reservation (id, guest_sub, hotel_id, room_type_id, check_in, check_out, rooms, status,
                                         total_mad, hold_expires_at, idempotency_key, guest_name, guest_email,
                                         created_at)
                VALUES (?, ?, ?, ?, ?, ?, 2, ?, 1400.50, ?, ?, 'Test Guest', 'guest@test.ma', ?)
                """,
                id,
                sub,
                hotelId,
                roomTypeId,
                TODAY.plusDays(in),
                TODAY.plusDays(out),
                status,
                holdExpiresAt == null ? null : Timestamp.from(holdExpiresAt),
                UUID.randomUUID(),
                Timestamp.from(BASE_CREATED.plus(created++, ChronoUnit.MINUTES)));
        return id.toString();
    }

    private String row(String status, int in, int out, Instant holdExpiresAt) {
        return row(guestSub, status, in, out, holdExpiresAt);
    }

    private static Instant ago() {
        return Instant.now().minus(1, ChronoUnit.MINUTES);
    }

    private static Instant ahead() {
        return Instant.now().plus(10, ChronoUnit.MINUTES);
    }

    private ResultActions list(String query) throws Exception {
        return mvc.perform(get(RESERVATIONS + query).with(guest(guestSub)));
    }

    private List<String> ids(String query) throws Exception {
        String body =
                list(query).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.items[*].id");
    }

    @Test
    void upcomingAndPastSplitTheGuestsReservationsAndNeverShowAnotherGuests() throws Exception {
        String confirmedAhead = row("CONFIRMED", 10, 12, ago());
        String liveHold = row("HELD", 5, 7, ahead());
        String endedHoldNotSwept = row("HELD", 3, 4, ago());
        String expired = row("EXPIRED", 8, 9, ago());
        String cancelled = row("CANCELLED", 9, 10, ago());
        String stayOver = row("CONFIRMED", -5, -2, ago());
        String checkOutToday = row("CONFIRMED", -2, 0, ago());
        String inProgress = row("CONFIRMED", -1, 1, ago());
        String heldWithoutExpiry = row("HELD", 4, 6, null);
        String liveHoldStayOver = row("HELD", -3, 0, ahead());
        String intruder = "intruder-" + UUID.randomUUID();
        row(intruder, "CONFIRMED", 4, 6, ago());
        row(intruder, "CANCELLED", 4, 6, ago());

        assertThat(ids("?scope=upcoming")).as("check_in ASC").containsExactly(inProgress, liveHold, confirmedAhead);
        assertThat(ids("?scope=past"))
                .as("check_in DESC")
                .containsExactly(
                        cancelled,
                        expired,
                        heldWithoutExpiry,
                        endedHoldNotSwept,
                        checkOutToday,
                        liveHoldStayOver,
                        stayOver);
    }

    @Test
    void eachItemCarriesTheStoredFieldsAndCatalogNames() throws Exception {
        Instant expiry = ahead().truncatedTo(ChronoUnit.MICROS);
        String id = row("HELD", 5, 7, expiry);

        String body = list("?scope=upcoming")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(id))
                .andExpect(jsonPath("$.items[0].status").value("HELD"))
                .andExpect(
                        jsonPath("$.items[0].checkIn").value(TODAY.plusDays(5).toString()))
                .andExpect(
                        jsonPath("$.items[0].checkOut").value(TODAY.plusDays(7).toString()))
                .andExpect(jsonPath("$.items[0].rooms").value(2))
                .andExpect(jsonPath("$.items[0].hotel.id").value(hotelId.toString()))
                .andExpect(jsonPath("$.items[0].hotel.name").value("Riad Test"))
                .andExpect(jsonPath("$.items[0].hotel.city").value("Marrakech"))
                .andExpect(jsonPath("$.items[0].roomType.id").value(roomTypeId.toString()))
                .andExpect(jsonPath("$.items[0].roomType.name").value("Double"))
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(body).as("exact NUMERIC, scale kept, like the detail").contains("\"totalMad\":1400.50");
        assertThat(Instant.parse(JsonPath.read(body, "$.items[0].holdExpiresAt")))
                .isEqualTo(expiry);
    }

    @Test
    void aNewGuestHasEmptyPages() throws Exception {
        list("?scope=upcoming")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.hasMore").value(false));
        list("?scope=past")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.hasMore").value(false));
    }

    @Test
    void sameCheckInIsOrderedByCreationThenPagesReportHasMore() throws Exception {
        String first = row("CONFIRMED", 5, 6, ago());
        String second = row("CONFIRMED", 5, 7, ago());
        String third = row("CONFIRMED", 6, 7, ago());
        String pastFirst = row("CANCELLED", 5, 6, ago());
        String pastSecond = row("CANCELLED", 5, 6, ago());

        list("?scope=upcoming&page=0&size=2")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.hasMore").value(true));
        assertThat(ids("?scope=upcoming&page=0&size=2")).containsExactly(first, second);
        list("?scope=upcoming&page=1&size=2")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.hasMore").value(false));
        assertThat(ids("?scope=upcoming&page=1&size=2")).containsExactly(third);
        list("?scope=upcoming&page=0&size=3").andExpect(jsonPath("$.hasMore").value(false));
        assertThat(ids("?scope=upcoming&page=5&size=2")).isEmpty();

        assertThat(ids("?scope=past")).as("newest first on a tie").containsExactly(pastSecond, pastFirst);
        list("?scope=past&size=1").andExpect(jsonPath("$.hasMore").value(true));
        assertThat(ids("?scope=past&page=1&size=1")).containsExactly(pastFirst);
        list("?scope=past&page=1&size=1").andExpect(jsonPath("$.hasMore").value(false));
    }

    @Test
    void sizeFiftyIsAccepted() throws Exception {
        list("?scope=past&size=50")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(50));
    }

    @Test
    void everyInvalidParameterIsA400ValidationFailed() throws Exception {
        for (String query : List.of(
                "",
                "?scope=",
                "?scope=soon",
                "?scope=UPCOMING",
                "?scope=upcoming&page=-1",
                "?scope=upcoming&size=0",
                "?scope=upcoming&size=51",
                "?scope=upcoming&page=abc",
                "?scope=upcoming&size=abc")) {
            list(query)
                    .andExpect(status().isBadRequest())
                    .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }
    }

    @Test
    void anonymousIs401AndAnAdminTokenIs403() throws Exception {
        mvc.perform(get(RESERVATIONS + "?scope=upcoming")).andExpect(status().isUnauthorized());
        mvc.perform(get(RESERVATIONS + "?scope=upcoming").with(admin(owner))).andExpect(status().isForbidden());
    }
}
