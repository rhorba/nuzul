package ma.nuzul.reservation.adapter.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.reservation.ReservationContact;
import ma.nuzul.reservation.ReservationContacts;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Answers {@link ReservationContacts} with one primary-key read on reservation. */
@Component
class JdbcReservationContacts implements ReservationContacts {

    static final String FIND = """
            SELECT id, hotel_id, room_type_id, guest_name, guest_email, check_in, check_out, rooms, status, total_mad
            FROM reservation WHERE id = :id
            """;

    private final JdbcClient jdbc;

    JdbcReservationContacts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<ReservationContact> find(UUID reservationId) {
        return jdbc.sql(FIND)
                .param("id", reservationId)
                .query(JdbcReservationContacts::map)
                .optional();
    }

    private static ReservationContact map(ResultSet rs, int row) throws SQLException {
        return new ReservationContact(
                rs.getObject("id", UUID.class),
                rs.getObject("hotel_id", UUID.class),
                rs.getObject("room_type_id", UUID.class),
                rs.getString("guest_name"),
                rs.getString("guest_email"),
                rs.getObject("check_in", LocalDate.class),
                rs.getObject("check_out", LocalDate.class),
                rs.getInt("rooms"),
                rs.getString("status"),
                rs.getBigDecimal("total_mad"));
    }
}
