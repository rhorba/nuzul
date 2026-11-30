package ma.nuzul.reservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Story 3.4: the guest contact the notifier reads never prints the guest's name or email. */
class ReservationContactTest {

    @Test
    void toStringMasksTheGuestNameAndEmailButKeepsTheRest() {
        UUID reservationId = UUID.randomUUID();
        var contact = new ReservationContact(
                reservationId,
                UUID.randomUUID(),
                UUID.randomUUID(),
                "Amina Benali",
                "amina.benali@example.ma",
                LocalDate.parse("2026-12-01"),
                LocalDate.parse("2026-12-03"),
                1,
                "CONFIRMED",
                new BigDecimal("1400.00"));

        assertThat(contact.toString())
                .doesNotContain("Amina")
                .doesNotContain("Benali")
                .doesNotContain("amina.benali")
                .doesNotContain("example.ma")
                .contains("guestName=***", "guestEmail=***")
                .contains(reservationId.toString(), "CONFIRMED", "1400.00", "2026-12-01");
    }
}
