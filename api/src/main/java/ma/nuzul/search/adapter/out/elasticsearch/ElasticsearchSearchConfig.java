package ma.nuzul.search.adapter.out.elasticsearch;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import java.time.Clock;
import ma.nuzul.search.application.HotelSearchIndex;
import ma.nuzul.search.application.HotelSearchQuery;
import ma.nuzul.search.application.SearchProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Wires the hotel index on Boot's auto-configured {@link ElasticsearchClient} ({@code spring.elasticsearch.*}). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(SearchProperties.class)
class ElasticsearchSearchConfig {

    @Bean
    HotelSearchIndex hotelSearchIndex(ElasticsearchClient client, SearchProperties properties) {
        return new ElasticsearchHotelSearchIndex(client, properties.alias(), Clock.systemUTC());
    }

    /** The index query behind the {@code search} circuit breaker (story 3.3); the bare query is not a bean. */
    @Bean
    HotelSearchQuery hotelSearchQuery(
            ElasticsearchClient client,
            SearchProperties properties,
            SearchBreakerProperties breaker,
            CircuitBreaker searchCircuitBreaker) {
        requireSlowCallBelowTimeout(properties, breaker);
        return new CircuitBreakingHotelSearchQuery(
                new ElasticsearchHotelSearchQuery(client, properties.alias(), properties.queryTimeout()),
                searchCircuitBreaker);
    }

    /**
     * A search reaching the query timeout is cut and recorded as a failure, so a slow-call threshold at or above it
     * could never mark a call slow: the breaker would ignore an Elasticsearch that answers just under the timeout.
     */
    static void requireSlowCallBelowTimeout(SearchProperties properties, SearchBreakerProperties breaker) {
        if (breaker.slowCallDurationThreshold().compareTo(properties.queryTimeout()) >= 0) {
            throw new IllegalStateException("app.search.breaker.slow-call-duration-threshold ("
                    + breaker.slowCallDurationThreshold() + ") must be below app.search.query-timeout ("
                    + properties.queryTimeout() + ")");
        }
    }
}
