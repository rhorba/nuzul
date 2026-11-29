package ma.nuzul.search.adapter.out.elasticsearch;

import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig.SlidingWindowType;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import io.github.resilience4j.circuitbreaker.event.CircuitBreakerOnStateTransitionEvent;
import io.github.resilience4j.micrometer.tagged.TaggedCircuitBreakerMetrics;
import io.micrometer.core.instrument.MeterRegistry;
import ma.nuzul.search.application.SearchUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * The {@value #BREAKER_NAME} circuit breaker (story 3.3), with its {@code resilience4j.circuitbreaker.*} meters
 * (tagged {@code name=search}) and one log line per state change, never one per request.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(SearchBreakerProperties.class)
class SearchBreakerConfig {

    static final String BREAKER_NAME = "search";

    private static final Logger log = LoggerFactory.getLogger(SearchBreakerConfig.class);

    @Bean
    CircuitBreaker searchCircuitBreaker(SearchBreakerProperties properties, MeterRegistry meters) {
        CircuitBreakerRegistry registry = CircuitBreakerRegistry.of(config(properties));
        TaggedCircuitBreakerMetrics.ofCircuitBreakerRegistry(registry).bindTo(meters);
        CircuitBreaker breaker = registry.circuitBreaker(BREAKER_NAME);
        breaker.getEventPublisher().onStateTransition(SearchBreakerConfig::logTransition);
        return breaker;
    }

    /**
     * Only {@link SearchUnavailableException} counts as a failure; any other exception is ignored (neither failure nor
     * success), so a bug cannot open the breaker and send every search to Postgres.
     */
    static CircuitBreakerConfig config(SearchBreakerProperties properties) {
        return CircuitBreakerConfig.custom()
                .slidingWindowType(SlidingWindowType.COUNT_BASED)
                .slidingWindowSize(properties.slidingWindowSize())
                .minimumNumberOfCalls(properties.minimumNumberOfCalls())
                .failureRateThreshold(properties.failureRateThreshold())
                .slowCallDurationThreshold(properties.slowCallDurationThreshold())
                .slowCallRateThreshold(properties.slowCallRateThreshold())
                .waitDurationInOpenState(properties.waitDurationInOpenState())
                .permittedNumberOfCallsInHalfOpenState(properties.permittedCallsInHalfOpenState())
                .recordException(e -> e instanceof SearchUnavailableException)
                .ignoreException(e -> !(e instanceof SearchUnavailableException))
                .build();
    }

    /** WARN when searches start going to Postgres, INFO for the way back. */
    static void logTransition(CircuitBreakerOnStateTransitionEvent event) {
        CircuitBreaker.State to = event.getStateTransition().getToState();
        if (to == CircuitBreaker.State.OPEN || to == CircuitBreaker.State.FORCED_OPEN) {
            log.warn(
                    "Search circuit breaker '{}' {}: searches are served from Postgres (degraded) until Elasticsearch"
                            + " recovers",
                    event.getCircuitBreakerName(),
                    event.getStateTransition());
        } else {
            log.info("Search circuit breaker '{}' {}", event.getCircuitBreakerName(), event.getStateTransition());
        }
    }
}
