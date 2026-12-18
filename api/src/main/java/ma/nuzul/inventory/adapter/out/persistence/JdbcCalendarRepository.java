package ma.nuzul.inventory.adapter.out.persistence;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.application.CalendarQueryPort;
import ma.nuzul.inventory.domain.CalendarNight;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Plain JDBC over room_inventory and rate for the admin calendar, like {@link JdbcStayNightsRepository}. No lock. */
@Repository
class JdbcCalendarRepository implements CalendarQueryPort {

    /*
     * One row per night of [from, to) from generate_series, LEFT JOINed to both tables on (room_type_id, night). The
     * half-open range is repeated on each join so room_inventory prunes to the range's partitions at plan time.
     * price_mad stays NUMERIC; free_cancel_hours is not read. The series is integer day offsets (date + int = date),
     * so the nights never pass through timestamptz and do not depend on the session time zone.
     */
    static final String CALENDAR = """
            SELECT g.night, i.total, coalesce(i.reserved, 0) AS reserved, r.price_mad, r.refundable
            FROM generate_series(0, :to::date - :from::date - 1) AS s(d)
            CROSS JOIN LATERAL (SELECT :from::date + s.d AS night) g
            LEFT JOIN room_inventory i
              ON i.room_type_id = :roomTypeId AND i.night = g.night AND i.night >= :from AND i.night < :to
            LEFT JOIN rate r
              ON r.room_type_id = :roomTypeId AND r.night = g.night AND r.night >= :from AND r.night < :to
            ORDER BY g.night
            """;

    private final JdbcClient jdbc;

    JdbcCalendarRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<CalendarNight> calendar(UUID roomTypeId, LocalDate from, LocalDate toExclusive) {
        return jdbc.sql(CALENDAR)
                .param("roomTypeId", roomTypeId)
                .param("from", from)
                .param("to", toExclusive)
                .query((rs, n) -> new CalendarNight(
                        rs.getObject("night", LocalDate.class),
                        rs.getObject("total", Integer.class),
                        rs.getInt("reserved"),
                        rs.getBigDecimal("price_mad"),
                        rs.getObject("refundable", Boolean.class)))
                .list();
    }
}
