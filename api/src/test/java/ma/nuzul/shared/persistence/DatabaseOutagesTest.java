package ma.nuzul.shared.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.SQLTransientConnectionException;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.transaction.CannotCreateTransactionException;

/** Which failures count as a Postgres outage (story 3.4, moved out of the Kafka error handlers unchanged). */
class DatabaseOutagesTest {

    @Test
    void transientAndUnreachableFailuresAreOutagesAnywhereInTheChain() {
        var timeout = new QueryTimeoutException("statement timeout");

        assertThat(DatabaseOutages.cause(timeout)).isSameAs(timeout);
        assertThat(DatabaseOutages.cause(new IllegalStateException("wrapped", timeout)))
                .isSameAs(timeout);
        assertThat(DatabaseOutages.cause(new DataAccessResourceFailureException("down")))
                .isNotNull();
        assertThat(DatabaseOutages.cause(
                        new CannotGetJdbcConnectionException("pool", new SQLTransientConnectionException())))
                .isNotNull();
        assertThat(DatabaseOutages.cause(new CannotCreateTransactionException("no connection")))
                .isNotNull();
    }

    @Test
    void badDataBugsAndOtherFailuresAreNot() {
        assertThat(DatabaseOutages.cause(new DuplicateKeyException("dup"))).isNull();
        assertThat(DatabaseOutages.cause(new DataIntegrityViolationException("not null")))
                .isNull();
        assertThat(DatabaseOutages.cause(new BadSqlGrammarException("t", "SELECT", new java.sql.SQLException())))
                .isNull();
        assertThat(DatabaseOutages.cause(new IllegalStateException("bug"))).isNull();
    }
}
