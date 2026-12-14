package ma.nuzul.shared.observability;

import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationPredicate;
import io.micrometer.observation.ObservationRegistry;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.observation.ServerRequestObservationContext;

/**
 * Keeps traces to real traffic (story 6.3). Without this, background work would bury the requests in Tempo: the
 * outbox relay alone polls every second, each poll a trace with its SQL, and Prometheus and the kubelet call
 * {@code /actuator} every few seconds. Dropped (no span and no observation metric):
 *
 * <ul>
 *   <li>requests to {@code /actuator/**} (probes, scrapes);
 *   <li>scheduled job runs ({@code tasks.scheduled.execution}): a relay send that belongs to a request still shows up,
 *       continued from the outbox row by {@code OutboxTracing};
 *   <li>a JDBC statement with no real observation around it: what is left of a dropped job's SQL;
 *   <li>Spring Security's filter-chain observations under a dropped request (the actuator calls);
 *   <li>Lettuce (Redis) commands: Lettuce never attaches them to the calling request, so each would be a separate
 *       root trace. Redis time still shows inside the request's span.
 * </ul>
 *
 * A dropped observation stays in scope as a no-op, which is what "no real observation around it" checks. This is not
 * applied to everything: the relay's Kafka send runs under the dropped scheduled run (the continued trace is opened on
 * the Tracer, not as an observation), and its producer observation must be kept.
 *
 * Request latency, the booking counters and the HTTP error rate are unaffected: they come from the API's own requests
 * and from Micrometer counters, not from these observations.
 */
@Configuration(proxyBeanMethods = false)
class ObservationConfig {

    static final String SCHEDULED_TASK = "tasks.scheduled.execution";
    static final String JDBC_PREFIX = "jdbc.";
    static final String SECURITY_PREFIX = "spring.security.";
    static final String LETTUCE = "lettuce";

    @Bean
    ObservationPredicate trafficOnly(ObjectProvider<ObservationRegistry> registry) {
        return (name, context) -> {
            if (context instanceof ServerRequestObservationContext request) {
                return !request.getCarrier().getRequestURI().startsWith("/actuator");
            }
            if (SCHEDULED_TASK.equals(name) || LETTUCE.equals(name)) {
                return false;
            }
            if (name.startsWith(JDBC_PREFIX)) {
                return underRealWork(registry, true);
            }
            if (name.startsWith(SECURITY_PREFIX)) {
                return underRealWork(registry, false);
            }
            return true;
        };
    }

    /**
     * Whether the current observation is real work. The parent is attached only when the observation starts, so this
     * asks the registry what is current now; a dropped parent sits in scope as a no-op.
     */
    private static boolean underRealWork(ObjectProvider<ObservationRegistry> registry, boolean parentRequired) {
        Observation current = registry.getObject().getCurrentObservation();
        if (current == null) {
            return !parentRequired;
        }
        return !current.isNoop();
    }
}
