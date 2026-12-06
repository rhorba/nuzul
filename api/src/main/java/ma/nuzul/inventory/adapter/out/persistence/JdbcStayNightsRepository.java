package ma.nuzul.inventory.adapter.out.persistence;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.StayNight;
import ma.nuzul.inventory.application.StayNightsPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Plain JDBC over room_inventory full-joined to rate, like {@link JdbcStayAvailabilityRepository}. Reads only, no lock. */
@Repository
class JdbcStayNightsRepository implements StayNightsPort {

    /*
     * Both sides are cut to the room types and the half-open range first (so room_inventory prunes to the stay's
     * partitions), then full-joined on the shared (room_type_id, night) primary key: a night with only a rate, or only
     * an inventory row, still comes back with the other side null. price_mad stays NUMERIC; free is total - reserved.
     */
    static final String STAY_NIGHTS = """
            SELECT coalesce(i.room_type_id, r.room_type_id) AS room_type_id,
                   coalesce(i.night, r.night) AS night,
                   r.price_mad,
                   i.total - i.reserved AS free
            FROM (SELECT room_type_id, night, total, reserved FROM room_inventory
                  WHERE room_type_id = ANY(:ids::uuid[]) AND night >= :checkIn AND night < :checkOut) i
            FULL JOIN (SELECT room_type_id, night, price_mad FROM rate
                       WHERE room_type_id = ANY(:ids::uuid[]) AND night >= :checkIn AND night < :checkOut) r
              ON r.room_type_id = i.room_type_id AND r.night = i.night
            """;

    private final JdbcClient jdbc;

    JdbcStayNightsRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<RoomTypeNight> nights(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut) {
        String[] ids = roomTypeIds.stream().map(UUID::toString).toArray(String[]::new);
        return jdbc.sql(STAY_NIGHTS)
                .param("ids", ids)
                .param("checkIn", checkIn)
                .param("checkOut", checkOut)
                .query((rs, n) -> new RoomTypeNight(
                        rs.getObject("room_type_id", UUID.class),
                        new StayNight(
                                rs.getObject("night", LocalDate.class),
                                rs.getBigDecimal("price_mad"),
                                rs.getObject("free", Integer.class))))
                .list();
    }
}
