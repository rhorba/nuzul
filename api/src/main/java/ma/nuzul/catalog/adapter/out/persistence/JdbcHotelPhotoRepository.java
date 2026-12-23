package ma.nuzul.catalog.adapter.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.application.HotelPhotoRepositoryPort;
import ma.nuzul.catalog.domain.HotelPhoto;
import ma.nuzul.catalog.domain.PhotoType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Plain JDBC over {@code hotel_photo} (V9), like the inventory adapters: the table has no aggregate behaviour. */
@Repository
class JdbcHotelPhotoRepository implements HotelPhotoRepositoryPort {

    private static final String COLUMNS = "id, hotel_id, object_key, content_type, size_bytes, created_at";

    /*
     * Serializes cap checks per hotel: concurrent confirms for one hotel queue on its row, so the count they see
     * includes every photo committed before them. FOR NO KEY UPDATE, not FOR UPDATE: it does not block the KEY SHARE
     * lock other inserts' foreign-key checks take on the hotel row (room types, other tables).
     */
    static final String LOCK_HOTEL = "SELECT id FROM hotel WHERE id = :hotelId FOR NO KEY UPDATE";

    /* ON CONFLICT on the UNIQUE object_key: a key confirmed twice inserts nothing instead of aborting the transaction. */
    static final String INSERT = """
            INSERT INTO hotel_photo (id, hotel_id, object_key, content_type, size_bytes, created_at)
            VALUES (:id, :hotelId, :key, :contentType, :sizeBytes, :createdAt)
            ON CONFLICT (object_key) DO NOTHING
            """;

    private final JdbcClient jdbc;

    JdbcHotelPhotoRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public int countByHotel(UUID hotelId) {
        return jdbc.sql("SELECT count(*) FROM hotel_photo WHERE hotel_id = :hotelId")
                .param("hotelId", hotelId)
                .query(Integer.class)
                .single();
    }

    @Override
    public boolean existsByKey(String objectKey) {
        return jdbc.sql("SELECT EXISTS (SELECT 1 FROM hotel_photo WHERE object_key = :key)")
                .param("key", objectKey)
                .query(Boolean.class)
                .single();
    }

    @Override
    public List<HotelPhoto> findAllByHotel(UUID hotelId) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM hotel_photo WHERE hotel_id = :hotelId ORDER BY created_at, id")
                .param("hotelId", hotelId)
                .query(JdbcHotelPhotoRepository::photo)
                .list();
    }

    @Override
    public Optional<HotelPhoto> findByIdAndHotel(UUID id, UUID hotelId) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM hotel_photo WHERE id = :id AND hotel_id = :hotelId")
                .param("id", id)
                .param("hotelId", hotelId)
                .query(JdbcHotelPhotoRepository::photo)
                .optional();
    }

    @Override
    @Transactional
    public InsertOutcome insertWithinCap(HotelPhoto photo, int maxPerHotel) {
        jdbc.sql(LOCK_HOTEL).param("hotelId", photo.hotelId()).query(UUID.class).single();
        // Duplicate before cap: a second confirm of a key that just took the last slot must hear DUPLICATE_KEY (its
        // object is in use, never delete it), not CAP_REACHED. Under the lock this sees every committed confirm of the
        // hotel; ON CONFLICT below still covers a row of the same key under another hotel (cannot happen: keys embed
        // the hotel id).
        if (existsByKey(photo.objectKey())) {
            return InsertOutcome.DUPLICATE_KEY;
        }
        if (countByHotel(photo.hotelId()) >= maxPerHotel) {
            return InsertOutcome.CAP_REACHED;
        }
        int inserted = jdbc.sql(INSERT)
                .param("id", photo.id())
                .param("hotelId", photo.hotelId())
                .param("key", photo.objectKey())
                .param("contentType", photo.type().mediaType())
                .param("sizeBytes", photo.sizeBytes())
                .param("createdAt", OffsetDateTime.ofInstant(photo.createdAt(), ZoneOffset.UTC))
                .update();
        return inserted == 1 ? InsertOutcome.INSERTED : InsertOutcome.DUPLICATE_KEY;
    }

    @Override
    public boolean delete(UUID id, UUID hotelId) {
        return jdbc.sql("DELETE FROM hotel_photo WHERE id = :id AND hotel_id = :hotelId")
                        .param("id", id)
                        .param("hotelId", hotelId)
                        .update()
                == 1;
    }

    private static HotelPhoto photo(ResultSet rs, int row) throws SQLException {
        String contentType = rs.getString("content_type");
        return new HotelPhoto(
                rs.getObject("id", UUID.class),
                rs.getObject("hotel_id", UUID.class),
                rs.getString("object_key"),
                PhotoType.ofMediaType(contentType)
                        .orElseThrow(() -> new IllegalStateException("Unknown photo type " + contentType)),
                rs.getLong("size_bytes"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant());
    }
}
