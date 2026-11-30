package ma.nuzul.shared.outbox;

import java.time.Clock;
import java.time.Duration;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.ConsumerRecordRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.util.backoff.BackOff;
import org.springframework.util.backoff.ExponentialBackOff;

/**
 * The standard listener error handler ({@link KafkaConsumerConfig}: bounded retries, then the DLT; bad headers and
 * payloads straight to the DLT) as a fresh instance, for a module whose listener needs its own container factory and
 * adjusts the handler, plus the outage retry such listeners add to it: the search indexer waits out an Elasticsearch
 * or Postgres outage, the notification consumer a Postgres outage, instead of dead-lettering the record.
 */
public final class ListenerErrorHandlers {

    /** The property placeholder for the topics' partition count, which the DLT partitioning depends on. */
    public static final String PARTITIONS = OutboxTopicsConfig.PARTITIONS;

    static final long OUTAGE_INITIAL_INTERVAL_MS = 1_000;
    static final double OUTAGE_MULTIPLIER = 2.0;
    static final long OUTAGE_MAX_INTERVAL_MS = 30_000;

    /** At most one outage WARN per partition per this interval. */
    public static final Duration OUTAGE_LOG_INTERVAL = Duration.ofMinutes(1);

    private ListenerErrorHandlers() {}

    /** A new handler, configured exactly like the shared one; each container gets its own retry state. */
    public static DefaultErrorHandler standard(KafkaTemplate<String, String> kafka, int partitions) {
        return standard(KafkaConsumerConfig.deadLetterRecoverer(kafka, partitions), KafkaConsumerConfig.backOff());
    }

    /** The same classification with a given recoverer and back-off, so tests need neither a broker nor real waits. */
    public static DefaultErrorHandler standard(ConsumerRecordRecoverer recoverer, BackOff backOff) {
        return KafkaConsumerConfig.errorHandler(recoverer, backOff);
    }

    /**
     * {@code handler} with {@code outageBackOff} for failures {@code outageCause} recognises as an outage, and its own
     * (bounded) back-off for everything else; outage retries are logged by an {@link OutageRetryLog} named
     * {@code listener}, paced on {@code clock}. Bad headers and payloads keep going straight to the DLT: they are not
     * outages, and the handler's not-retryable classification still applies to them.
     *
     * <p>Trade-off: while the dependency is down, the listener's partitions stop at the failing record and fall behind
     * instead of dead-lettering every record that arrives during the outage; they resume in order once it is back.
     */
    public static DefaultErrorHandler withOutageRetry(
            DefaultErrorHandler handler,
            Function<Throwable, @Nullable Throwable> outageCause,
            BackOff outageBackOff,
            Clock clock,
            String listener) {
        handler.setBackOffFunction((record, exception) -> outageCause.apply(exception) != null ? outageBackOff : null);
        // An outage that ends in a different failure (or the reverse) starts that failure's own retry count afresh.
        handler.setResetStateOnExceptionChange(true);
        handler.setRetryListeners(new OutageRetryLog(listener, outageCause, clock, OUTAGE_LOG_INTERVAL));
        return handler;
    }

    /**
     * Retries every 1 s growing to every {@value #OUTAGE_MAX_INTERVAL_MS} ms, with no max attempts and no max elapsed
     * time: the record waits for the dependency. The cap keeps each wait well inside {@code max.poll.interval.ms}, so
     * the consumer never leaves its group while it waits.
     */
    public static ExponentialBackOff outageBackOff() {
        var backOff = new ExponentialBackOff(OUTAGE_INITIAL_INTERVAL_MS, OUTAGE_MULTIPLIER);
        backOff.setMaxInterval(OUTAGE_MAX_INTERVAL_MS);
        return backOff;
    }

    /**
     * The first cause in {@code exception}'s chain that says Postgres is unavailable rather than the record or the code
     * being wrong, or null. Such a failure passes once the database is back:
     *
     * <ul>
     *   <li>{@link TransientDataAccessException}: Spring's "may succeed if retried" (query or lock timeout, deadlock,
     *       a connection reset mid-statement, an exhausted pool).
     *   <li>{@link DataAccessResourceFailureException}: Postgres unreachable, including
     *       {@code CannotGetJdbcConnectionException}, its subclass.
     *   <li>{@link CannotCreateTransactionException}: no connection to begin the claim's transaction with; the
     *       transaction manager wraps the raw {@code SQLException}, so no DataAccessException is in the chain. It is
     *       not a DataAccessException either, hence listed on its own.
     * </ul>
     *
     * Every other DataAccessException (constraint violation, bad SQL, ...) is a bug or bad data: retrying it forever
     * would block the partition for good, so it keeps the bounded retries and the DLT.
     */
    public static @Nullable Throwable databaseOutageCause(Throwable exception) {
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
