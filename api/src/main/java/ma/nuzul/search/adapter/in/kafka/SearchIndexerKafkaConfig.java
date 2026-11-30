package ma.nuzul.search.adapter.in.kafka;

import java.time.Clock;
import ma.nuzul.search.application.SearchUnavailableException;
import ma.nuzul.shared.outbox.ListenerErrorHandlers;
import ma.nuzul.shared.persistence.DatabaseOutages;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.kafka.autoconfigure.ConcurrentKafkaListenerContainerFactoryConfigurer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.BackOff;
import org.springframework.util.backoff.ExponentialBackOff;

/**
 * The search indexer's own listener container factory: Boot's settings (same configurer as the default factory) and
 * the standard error handler, except that an outage ({@link #outageCause}: Elasticsearch or Postgres unavailable,
 * anywhere in the cause chain) is retried without limit, every 1 s growing to every 30 s
 * ({@link ListenerErrorHandlers#withOutageRetry}), instead of 3 times and then to the DLT. Other failures keep the
 * bounded retries and the DLT; bad headers and payloads still go straight to the DLT. While it waits,
 * {@code OutageRetryLog} logs a WARN per stuck partition once a minute.
 *
 * <p>Trade-off: while Elasticsearch is down, the indexer's partitions stop at the failing record and fall behind.
 * Nothing else waits on them: catalog and rate writes commit with their outbox rows as usual, and the relay keeps
 * publishing. Search is eventually consistent anyway; when the cluster is back the indexer resumes from the stuck
 * record and catches up in order. Dead-lettering instead would silently drop every change made during the outage
 * from search until each hotel changed again or a reindex ran. A 30 s cap keeps each wait well inside
 * {@code max.poll.interval.ms}, so the consumer never leaves its group while it waits.
 */
@Configuration(proxyBeanMethods = false)
class SearchIndexerKafkaConfig {

    static final String CONTAINER_FACTORY = "searchIndexerContainerFactory";

    /** Names this listener in the outage log line. */
    static final String LISTENER = "Search indexer";

    @Bean(CONTAINER_FACTORY)
    ConcurrentKafkaListenerContainerFactory<Object, Object> searchIndexerContainerFactory(
            ConcurrentKafkaListenerContainerFactoryConfigurer configurer,
            ConsumerFactory<Object, Object> consumerFactory,
            KafkaTemplate<String, String> kafka,
            @Value(ListenerErrorHandlers.PARTITIONS) int partitions) {
        var factory = new ConcurrentKafkaListenerContainerFactory<Object, Object>();
        configurer.configure(factory, consumerFactory);
        factory.setCommonErrorHandler(errorHandler(kafka, partitions));
        return factory;
    }

    static DefaultErrorHandler errorHandler(KafkaTemplate<String, String> kafka, int partitions) {
        // The system clock, not the application's Clock bean: this only paces log lines, and a test's fixed clock
        // would silence every warning after the first.
        return withOutageRetry(ListenerErrorHandlers.standard(kafka, partitions), outageBackOff(), Clock.systemUTC());
    }

    /**
     * {@code handler} with {@code outageBackOff} for outages; its own (bounded) back-off for everything else; outage
     * retries logged on {@code clock}'s time.
     */
    static DefaultErrorHandler withOutageRetry(DefaultErrorHandler handler, BackOff outageBackOff, Clock clock) {
        return ListenerErrorHandlers.withOutageRetry(
                handler, SearchIndexerKafkaConfig::outageCause, outageBackOff, clock, LISTENER);
    }

    static boolean isOutage(Throwable exception) {
        return outageCause(exception) != null;
    }

    /**
     * The first cause in {@code exception}'s chain that says a dependency is down rather than the record or the code
     * being wrong, or null. Such a failure passes once the dependency is back, so the record waits for it instead of
     * being dead-lettered: a {@link SearchUnavailableException} (Elasticsearch unreachable, timed out, 429 or 5xx) or
     * a Postgres outage ({@link DatabaseOutages#cause}: transient data access failure, database
     * unreachable, no connection for the transaction). Every other failure keeps the bounded retries and the DLT.
     */
    static @Nullable Throwable outageCause(Throwable exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof SearchUnavailableException) {
                return cause;
            }
            if (cause.getCause() == cause) {
                break;
            }
        }
        return DatabaseOutages.cause(exception);
    }

    /** No max attempts and no max elapsed time: the record waits for the cluster (1 s growing to 30 s). */
    static ExponentialBackOff outageBackOff() {
        return ListenerErrorHandlers.outageBackOff();
    }
}
