package ma.nuzul.shared.persistence;

import org.jspecify.annotations.Nullable;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.transaction.CannotCreateTransactionException;

/**
 * Tells a Postgres outage (worth waiting out) from a failure of the work itself (worth counting or dead-lettering).
 * Used by the Kafka listeners' outage retry and by the guest email sender, which must not burn a row's attempt while
 * the database is down.
 */
public final class DatabaseOutages {

    private DatabaseOutages() {}

    /**
     * The first cause in {@code exception}'s chain that says Postgres is unavailable rather than the record or the code
     * being wrong, or null. Such a failure passes once the database is back:
     *
     * <ul>
     *   <li>{@link TransientDataAccessException}: Spring's "may succeed if retried" (query or lock timeout, deadlock,
     *       a connection reset mid-statement, an exhausted pool).
     *   <li>{@link DataAccessResourceFailureException}: Postgres unreachable, including
     *       {@code CannotGetJdbcConnectionException}, its subclass.
     *   <li>{@link CannotCreateTransactionException}: no connection to begin a transaction with; the transaction manager
     *       wraps the raw {@code SQLException}, so no DataAccessException is in the chain. It is not a
     *       DataAccessException either, hence listed on its own.
     * </ul>
     *
     * Every other DataAccessException (constraint violation, bad SQL, ...) is a bug or bad data, not an outage.
     */
    public static @Nullable Throwable cause(Throwable exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof TransientDataAccessException
                    || cause instanceof DataAccessResourceFailureException
                    || cause instanceof CannotCreateTransactionException) {
                return cause;
            }
            if (cause.getCause() == cause) {
                return null;
            }
        }
        return null;
    }
}
