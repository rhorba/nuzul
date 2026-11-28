package ma.nuzul.search.adapter.out.elasticsearch;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.hibernate.validator.constraints.time.DurationMin;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * {@code app.search.breaker.*} (story 3.3): the circuit breaker in front of Elasticsearch searches. Count-based: the
 * last {@code slidingWindowSize} calls decide, once at least {@code minimumNumberOfCalls} were made.
 *
 * @param failureRateThreshold percentage of calls failing with an outage that opens the breaker
 * @param slowCallDurationThreshold a call slower than this counts as slow; must be below {@code app.search.query-timeout},
 *     since a call reaching the timeout is already a failure (checked at startup)
 * @param slowCallRateThreshold percentage of slow calls that opens the breaker
 * @param waitDurationInOpenState how long searches go straight to Postgres before trying Elasticsearch again
 * @param permittedCallsInHalfOpenState trial calls that decide whether to close again
 */
@Validated
@ConfigurationProperties("app.search.breaker")
public record SearchBreakerProperties(
        @DefaultValue("50") @Min(1) @Max(100) float failureRateThreshold,

        @DefaultValue("500ms") @NotNull @DurationMin(millis = 1)
        Duration slowCallDurationThreshold,

        @DefaultValue("50") @Min(1) @Max(100) float slowCallRateThreshold,
        @DefaultValue("20") @Min(1) int slidingWindowSize,
        @DefaultValue("10") @Min(1) int minimumNumberOfCalls,

        @DefaultValue("30s") @NotNull @DurationMin(millis = 1)
        Duration waitDurationInOpenState,

        @DefaultValue("3") @Min(1) int permittedCallsInHalfOpenState) {}
