package ma.nuzul.inventory.adapter.out.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Story 6.3: a write the inventory_no_oversell CHECK refuses is counted (the guarded UPDATE should make it impossible,
 * so the alert fires on the first one) and still fails the caller; other integrity errors are not counted.
 */
class OversellBlockedMetricTest {

    private static final LocalDate IN = LocalDate.of(2026, 12, 20);

    private final JdbcClient jdbc = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final JdbcInventoryRepository repository = new JdbcInventoryRepository(jdbc, registry);

    private void failWith(String sql, String message) {
        when(jdbc.sql(sql)
                        .param(anyString(), any())
                        .param(anyString(), any())
                        .param(anyString(), any())
                        .param(anyString(), any())
                        .update())
                .thenThrow(new DataIntegrityViolationException("update failed", new SQLException(message, "23514")));
    }

    private double blocked(String operation) {
        return registry.get(JdbcInventoryRepository.OVERSELL_BLOCKED)
                .tag("operation", operation)
                .counter()
                .count();
    }

    @Test
    void bothSeriesStartAtZero() {
        assertThat(blocked("reserve")).isZero();
        assertThat(blocked("release")).isZero();
    }

    @Test
    void aReserveRefusedByTheCheckIsCountedAndStillFails() {
        failWith(
                JdbcInventoryRepository.RESERVE,
                "new row for relation \"room_inventory_p2026_12\" violates check constraint \"inventory_no_oversell\"");

        assertThatThrownBy(() -> repository.reserve(UUID.randomUUID(), IN, IN.plusDays(1), 1))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(blocked("reserve")).isEqualTo(1);
        assertThat(blocked("release")).isZero();
    }

    @Test
    void aReleaseRefusedByTheCheckIsCountedAndStillFails() {
        failWith(JdbcInventoryRepository.RELEASE, "violates check constraint \"inventory_no_oversell\"");

        assertThatThrownBy(() -> repository.release(UUID.randomUUID(), IN, IN.plusDays(1), 1))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(blocked("release")).isEqualTo(1);
    }

    @Test
    void otherIntegrityErrorsAreNotCounted() {
        failWith(JdbcInventoryRepository.RESERVE, "insert or update violates foreign key constraint \"x_fk\"");

        assertThatThrownBy(() -> repository.reserve(UUID.randomUUID(), IN, IN.plusDays(1), 1))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(blocked("reserve")).isZero();
    }
}
