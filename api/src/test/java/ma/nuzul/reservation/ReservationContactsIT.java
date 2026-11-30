package ma.nuzul.reservation;

import static ma.nuzul.inventory.ReserveFixtures.night;
import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** Story 3.4: the read API the email sender takes the guest's contact from, against real Postgres. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ReservationContactsIT {

    @Autowired
    ReservationContacts contacts;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void findReturnsTheStayStatusAndGuestContactOfAReservation() {
        var fx = new ReserveFixtures(jdbc);
        UUID roomType = fx.roomType("owner-" + UUID.randomUUID());
        UUID id = fx.reservation(roomType, "guest-" + UUID.randomUUID(), "CONFIRMED", null);
        UUID hotel = jdbc.queryForObject("SELECT hotel_id FROM room_type WHERE id = ?", UUID.class, roomType);

        ReservationContact c = contacts.find(id).orElseThrow();

        assertThat(c)
                .isEqualTo(new ReservationContact(
                        id,
                        hotel,
                        roomType,
                        "Test Guest",
                        "guest@test.ma",
                        night(0),
                        night(1),
                        1,
                        "CONFIRMED",
                        new BigDecimal("700.00")));
    }

    @Test
    void findOfAnUnknownReservationIsEmpty() {
        assertThat(contacts.find(UUID.randomUUID())).isEmpty();
    }
}
