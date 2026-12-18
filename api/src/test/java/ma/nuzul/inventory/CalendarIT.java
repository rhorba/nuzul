package ma.nuzul.inventory;

import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.support.AdminApi;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Story 5.2: the owner-scoped admin calendar, end to end through security, MVC and the generate_series LEFT JOIN on
 * Postgres. Fixed clock at noon (Casablanca) of the real current date, like {@link InventoryBulkIT}, so the premade
 * room_inventory partitions cover the window. Rows are seeded with SQL: this IT is about the read.
 */
@Import({TestcontainersConfiguration.class, CalendarIT.FixedClock.class})
@SpringBootTest
@AutoConfigureMockMvc
class CalendarIT {

    static final ZoneId ZONE = ZoneId.of("Africa/Casablanca");
    static final LocalDate TODAY = LocalDate.now(ZONE);

    @TestConfiguration(proxyBeanMethods = false)
    static class FixedClock {
        @Bean
        @Primary
        Clock fixedClock() {
            return Clock.fixed(TODAY.atTime(LocalTime.NOON).atZone(ZONE).toInstant(), ZONE);
        }
    }

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private final String ownerA = ownerSub("owner-a");
    private final String ownerB = ownerSub("owner-b");

    private static LocalDate day(int plusDays) {
        return TODAY.plusDays(plusDays);
    }

    private static String calendar(String roomTypeId) {
        return "/api/v1/admin/room-types/" + roomTypeId + "/calendar";
    }

    private ResultActions read(String roomTypeId, String owner, LocalDate from, LocalDate to) throws Exception {
        return mvc.perform(get(calendar(roomTypeId))
                .param("from", from.toString())
                .param("to", to.toString())
                .with(admin(owner)));
    }

    private void stock(String roomTypeId, LocalDate night, int total, int reserved) {
        jdbc.update(
                "INSERT INTO room_inventory (room_type_id, night, total, reserved) VALUES (?::uuid, ?, ?, ?)",
                roomTypeId,
                night,
                total,
                reserved);
    }

    private void price(String roomTypeId, LocalDate night, String priceMad, boolean refundable) {
        jdbc.update(
                "INSERT INTO rate (room_type_id, night, price_mad, refundable) VALUES (?::uuid, ?, ?::numeric, ?)",
                roomTypeId,
                night,
                priceMad,
                refundable);
    }

    @Test
    void mixedNightsComeBackOnePerNightWithNullsForMissingRows() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);
        stock(rt, day(1), 5, 0);
        price(rt, day(1), "450.50", true);
        stock(rt, day(2), 3, 0);
        price(rt, day(3), "600.00", false);
        /* Outside [from, to): must not leak in. */
        stock(rt, day(5), 9, 0);

        read(rt, ownerA, day(1), day(5))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("application/json"))
                .andExpect(jsonPath("$", hasSize(4)))
                .andExpect(jsonPath(
                        "$[*].night",
                        contains(day(1).toString(), day(2).toString(), day(3).toString(), day(4).toString())))
                .andExpect(jsonPath("$[0].total").value(5))
                .andExpect(jsonPath("$[0].reserved").value(0))
                .andExpect(jsonPath("$[0].priceMad").value(450.50))
                .andExpect(jsonPath("$[0].refundable").value(true))
                .andExpect(jsonPath("$[1].total").value(3))
                .andExpect(jsonPath("$[1].priceMad").value(nullValue()))
                .andExpect(jsonPath("$[1].refundable").value(nullValue()))
                .andExpect(jsonPath("$[2].total").value(nullValue()))
                .andExpect(jsonPath("$[2].reserved").value(0))
                .andExpect(jsonPath("$[2].priceMad").value(600.00))
                .andExpect(jsonPath("$[2].refundable").value(false))
                .andExpect(jsonPath("$[3].total").value(nullValue()))
                .andExpect(jsonPath("$[3].reserved").value(0))
                .andExpect(jsonPath("$[3].priceMad").value(nullValue()))
                .andExpect(jsonPath("$[3].refundable").value(nullValue()))
                /* Money keeps its NUMERIC(10,2) scale on the wire, like every other *Mad field; no cancel hours. */
                .andExpect(content().string(containsString("\"priceMad\":450.50")))
                .andExpect(content().string(containsString("\"priceMad\":600.00")))
                .andExpect(content().string(not(containsString("freeCancel"))));
    }

    @Test
    void reservedRoomsAreShown() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);
        stock(rt, day(1), 5, 0);
        jdbc.update(
                "UPDATE room_inventory SET reserved = reserved + 2 WHERE room_type_id = ?::uuid AND night = ?",
                rt,
                day(1));

        read(rt, ownerA, day(1), day(2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].total").value(5))
                .andExpect(jsonPath("$[0].reserved").value(2));
    }

    @Test
    void theWholeWindowOf180NightsIsReturned() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);
        stock(rt, day(179), 4, 1);

        read(rt, ownerA, day(0), day(180))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(180)))
                .andExpect(jsonPath("$[0].night").value(day(0).toString()))
                .andExpect(jsonPath("$[179].night").value(day(179).toString()))
                .andExpect(jsonPath("$[179].total").value(4))
                .andExpect(jsonPath("$[179].reserved").value(1));
    }

    @Test
    void toNotAfterFromIs400ValidationFailed() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        read(rt, ownerA, day(3), day(3))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void moreThan180NightsIs400ValidationFailed() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        read(rt, ownerA, day(0), day(181))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void missingOrMalformedDatesAre400ValidationFailed() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        mvc.perform(get(calendar(rt)).param("from", day(1).toString()).with(admin(ownerA)))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        mvc.perform(get(calendar(rt))
                        .param("from", "not-a-date")
                        .param("to", day(2).toString())
                        .with(admin(ownerA)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void fromBeforeTodayIs400NightOutsideWindow() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        read(rt, ownerA, day(-1), day(2))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("NIGHT_OUTSIDE_WINDOW"))
                .andExpect(jsonPath("$.nights", contains(day(-1).toString())));
    }

    @Test
    void toPastTheWindowEndIs400NightOutsideWindow() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        read(rt, ownerA, day(10), day(181))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("NIGHT_OUTSIDE_WINDOW"))
                .andExpect(jsonPath("$.nights", contains(day(180).toString())));
    }

    @Test
    void otherOwnerIs404RoomTypeNotFound() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);
        stock(rt, day(1), 5, 0);

        read(rt, ownerB, day(1), day(2))
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("ROOM_TYPE_NOT_FOUND"));
    }

    @Test
    void unknownRoomTypeIs404RoomTypeNotFound() throws Exception {
        read(UUID.randomUUID().toString(), ownerA, day(1), day(2))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROOM_TYPE_NOT_FOUND"));
    }

    @Test
    void guestIs403() throws Exception {
        String rt = AdminApi.createRoomType(mvc, ownerA);

        mvc.perform(get(calendar(rt))
                        .param("from", day(1).toString())
                        .param("to", day(2).toString())
                        .with(guest()))
                .andExpect(status().isForbidden());
    }

    @Test
    void noTokenIs401() throws Exception {
        mvc.perform(get(calendar(UUID.randomUUID().toString()))
                        .param("from", day(1).toString())
                        .param("to", day(2).toString()))
                .andExpect(status().isUnauthorized());
    }
}
