package ma.nuzul.catalog.adapter.out.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.catalog.application.HotelPhotoRepositoryPort.InsertOutcome;
import ma.nuzul.catalog.domain.HotelPhoto;
import ma.nuzul.catalog.domain.PhotoType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** Story 5.3: the per-hotel cap and the UNIQUE key on real Postgres, duplicate checked before the cap. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc // same cached context as the other MockMvc ITs
class JdbcHotelPhotoRepositoryIT {

    private static final int MAX = 3;

    @Autowired
    JdbcHotelPhotoRepository photos;

    @Autowired
    JdbcTemplate jdbc;

    private final UUID hotel = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        jdbc.update(
                "INSERT INTO hotel (id, owner_sub, name, city) VALUES (?, ?, 'Riad', 'Fes')",
                hotel,
                "photo-repo-" + UUID.randomUUID());
    }

    private HotelPhoto photo(String key) {
        return new HotelPhoto(
                UUID.randomUUID(), hotel, key, PhotoType.PNG, 10, Instant.now().truncatedTo(ChronoUnit.MICROS));
    }

    private String key() {
        return "hotels/" + hotel + "/" + UUID.randomUUID() + ".png";
    }

    private int rows() {
        return jdbc.queryForObject("SELECT count(*) FROM hotel_photo WHERE hotel_id = ?", Integer.class, hotel);
    }

    @Test
    void insertsBelowTheCapThenRefusesAtIt() {
        for (int i = 0; i < MAX; i++) {
            assertThat(photos.insertWithinCap(photo(key()), MAX)).isEqualTo(InsertOutcome.INSERTED);
        }

        assertThat(photos.insertWithinCap(photo(key()), MAX)).isEqualTo(InsertOutcome.CAP_REACHED);
        assertThat(rows()).isEqualTo(MAX);
    }

    /* Same key, last slot: the first confirm took it, so the second must hear DUPLICATE_KEY (keep the object), not CAP_REACHED (delete it). */
    @Test
    void aKeyAlreadyRecordedIsDuplicateEvenWhenTheCapIsFull() {
        String taken = key();
        photos.insertWithinCap(photo(key()), MAX);
        photos.insertWithinCap(photo(key()), MAX);
        assertThat(photos.insertWithinCap(photo(taken), MAX)).isEqualTo(InsertOutcome.INSERTED);

        assertThat(photos.insertWithinCap(photo(taken), MAX)).isEqualTo(InsertOutcome.DUPLICATE_KEY);
        assertThat(rows()).isEqualTo(MAX);
        assertThat(photos.existsByKey(taken)).isTrue();
    }

    @Test
    void listsOldestFirstAndDeletesWithinTheHotelOnly() {
        HotelPhoto older = photo(key());
        HotelPhoto newer = new HotelPhoto(
                UUID.randomUUID(),
                hotel,
                key(),
                PhotoType.WEBP,
                20,
                older.createdAt().plusSeconds(1));
        photos.insertWithinCap(newer, MAX);
        photos.insertWithinCap(older, MAX);

        assertThat(photos.findAllByHotel(hotel)).containsExactly(older, newer);
        assertThat(photos.countByHotel(hotel)).isEqualTo(2);
        assertThat(photos.findByIdAndHotel(older.id(), UUID.randomUUID())).isEmpty();
        assertThat(photos.delete(older.id(), UUID.randomUUID())).isFalse();
        assertThat(photos.delete(older.id(), hotel)).isTrue();
        assertThat(photos.findByIdAndHotel(older.id(), hotel)).isEmpty();
        assertThat(photos.findAllByHotel(hotel)).containsExactly(newer);
    }
}
