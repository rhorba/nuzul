package ma.nuzul.notification.adapter.in.kafka;

import java.time.Clock;
import ma.nuzul.shared.outbox.ListenerErrorHandlers;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.kafka.autoconfigure.ConcurrentKafkaListenerContainerFactoryConfigurer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.BackOff;

/**
 * The notification consumer's own listener container factory (story 3.4): Boot's settings (same configurer as the
 * default factory) and the standard error handler, except that a Postgres outage
 * ({@link ListenerErrorHandlers#databaseOutageCause}, anywhere in the cause chain) is retried without limit, every 1 s
 * growing to every 30 s, instead of 3 times (~3.5 s) and then to the DLT, which would lose the event's guest email for
 * a database blip. Other failures keep the bounded retries and the DLT; bad headers and payloads still go straight to
 * the DLT. While it waits, {@code OutageRetryLog} logs a WARN per stuck partition once a minute.
 *
 * <p>Trade-off: while Postgres is down, the consumer's partitions stop at the failing record and fall behind; nothing
 * waits on them (the reservation itself is already committed), and they catch up in order once the database is back.
 * The consumer's name and group ("notification") are unchanged: only the error handling differs.
 */
@Configuration(proxyBeanMethods = false)
class NotificationKafkaConfig {

    static final String CONTAINER_FACTORY = "notificationContainerFactory";

    /** Names this listener in the outage log line. */
    static final String LISTENER = "Notification consumer";

    @Bean(CONTAINER_FACTORY)
    ConcurrentKafkaListenerContainerFactory<Object, Object> notificationContainerFactory(
            ConcurrentKafkaListenerContainerFactoryConfigurer configurer,
            ConsumerFactory<Object, Object> consumerFactory,
            KafkaTemplate<String, String> kafka,
            @Value(ListenerErrorHandlers.PARTITIONS) int partitions) {
        var factory = new ConcurrentKafkaListenerContainerFactory<Object, Object>();
        configurer.configure(factory, consumerFactory);
        // The system clock, not the application's Clock bean: this only paces log lines.
        factory.setCommonErrorHandler(withOutageRetry(
                ListenerErrorHandlers.standard(kafka, partitions),
                ListenerErrorHandlers.outageBackOff(),
                Clock.systemUTC()));
        return factory;
    }

    /** {@code handler} with {@code outageBackOff} for Postgres outages, its own bounded back-off for the rest. */
    static DefaultErrorHandler withOutageRetry(DefaultErrorHandler handler, BackOff outageBackOff, Clock clock) {
        return ListenerErrorHandlers.withOutageRetry(
                handler, ListenerErrorHandlers::databaseOutageCause, outageBackOff, clock, LISTENER);
    }
}
