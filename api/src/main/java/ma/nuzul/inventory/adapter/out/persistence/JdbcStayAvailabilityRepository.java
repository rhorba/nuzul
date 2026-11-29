package ma.nuzul.inventory.adapter.out.persistence;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.inventory.application.StayAvailabilityPort;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Plain JDBC over room_inventory joined to rate, like the other inventory repositories. Reads only, takes no lock. */
@Repository
class JdbcStayAvailabilityRepository implements StayAvailabilityPort {

    /*
     * The inner join drops a night with no inventory row or no rate, the WHERE drops a night with too few free rooms,
     * and HAVING keeps only room types with every night of the half-open range left (both PKs are
     * (room_type_id, night), so each night counts at most once). sum() and the product stay NUMERIC. Ids travel as
     * text and are cast to uuid[] in Postgres, like JdbcRateRepository.
     */
    static final String STAY_TOTALS = """
            SELECT i.room_type_id, sum(r.price_mad) * :rooms AS total
            FROM room_inventory i
            JOIN rate r ON r.room_type_id = i.room_type_id AND r.night = i.night
            WHERE i.room_type_id = ANY(:ids::uuid[])
              AND i.night >= :checkIn AND i.night < :checkOut
              AND i.total - i.reserved >= :rooms
            GROUP BY i.room_type_id
            HAVING count(*) = :nights
            """;

    private final JdbcClient jdbc;

    JdbcStayAvailabilityRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Map<UUID, BigDecimal> stayTotals(
            Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut, int nights, int rooms) {
        String[] ids = roomTypeIds.stream().map(UUID::toString).toArray(String[]::new);
        Map<UUID, BigDecimal> totals = new HashMap<>();
        jdbc.sql(STAY_TOTALS)
                .param("ids", ids)
                .param("checkIn", checkIn)
                .param("checkOut", checkOut)
                .param("rooms", rooms)
                .param("nights", nights)
                .query((RowCallbackHandler)
                        rs -> totals.put(rs.getObject("room_type_id", UUID.class), rs.getBigDecimal("total")));
        return totals;
    }
}
