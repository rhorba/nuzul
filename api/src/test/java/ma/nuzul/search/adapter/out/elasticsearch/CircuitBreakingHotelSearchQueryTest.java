package ma.nuzul.search.adapter.out.elasticsearch;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;
import ma.nuzul.search.application.HotelSearchQuery;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchHits;
import ma.nuzul.search.application.SearchProperties;
import ma.nuzul.search.application.SearchUnavailableException;
import org.junit.jupiter.api.Test;

/** Story 3.3: the {@code search} breaker counts outages only and turns an open breaker into an outage. */
class CircuitBreakingHotelSearchQueryTest {

    private static final SearchCriteria CRITERIA = new SearchCriteria(
            "Marrakech",
            LocalDate.of(2026, 12, 10),
            LocalDate.of(2026, 12, 12),
            2,
            1,
            null,
            null,
            Set.of(),
            Set.of(),
            0,
            20);

    private static final SearchHits HITS = new SearchHits(List.of(), false);

    /** The application defaults: window 20, judged from 10 calls, opens at 50 %. */
    private static final SearchBreakerProperties DEFAULTS =
            new SearchBreakerProperties(50, Duration.ofSeconds(1), 50, 20, 10, Duration.ofSeconds(30), 3);

    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final CircuitBreaker breaker = new SearchBreakerConfig().searchCircuitBreaker(DEFAULTS, meters);
    private final CountingQuery delegate = new CountingQuery();
    private final CircuitBreakingHotelSearchQuery query = new CircuitBreakingHotelSearchQuery(delegate, breaker);

    /** Window and threshold of the defaults, but a short open state so half-open is reached quickly. */
    private static final SearchBreakerProperties QUICK_RETRY =
            new SearchBreakerProperties(50, Duration.ofSeconds(1), 50, 20, 10, Duration.ofMillis(50), 3);

    private static final Supplier<SearchHits> OUTAGE = () -> {
        throw new SearchUnavailableException("down", new RuntimeException());
    };

    @Test
    void afterTheWaitTrialCallsThatSucceedCloseTheBreaker() throws InterruptedException {
        var breaker = new SearchBreakerConfig().searchCircuitBreaker(QUICK_RETRY, new SimpleMeterRegistry());
        var query = new CircuitBreakingHotelSearchQuery(delegate, breaker);
        openWithOutages(query, breaker);

        Thread.sleep(150); // past the 50 ms open state: the next call is a half-open trial
        delegate.answer = () -> HITS;
        assertThat(query.search(CRITERIA)).isSameAs(HITS);
        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.HALF_OPEN);
        query.search(CRITERIA);
        query.search(CRITERIA);

        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.CLOSED);
    }

    @Test
    void failingTrialCallsReopenTheBreaker() throws InterruptedException {
        var breaker = new SearchBreakerConfig().searchCircuitBreaker(QUICK_RETRY, new SimpleMeterRegistry());
        var query = new CircuitBreakingHotelSearchQuery(delegate, breaker);
        openWithOutages(query, breaker);

        Thread.sleep(150);
        for (int i = 0; i < 3; i++) {
            assertThatThrownBy(() -> query.search(CRITERIA)).isInstanceOf(SearchUnavailableException.class);
        }

        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.OPEN);
    }

    @Test
    void slowSuccessfulCallsOpenTheBreakerToo() {
        var slowAfterAMillisecond =
                new SearchBreakerProperties(50, Duration.ofMillis(1), 50, 10, 10, Duration.ofSeconds(30), 3);
        var breaker = new SearchBreakerConfig().searchCircuitBreaker(slowAfterAMillisecond, new SimpleMeterRegistry());
        var query = new CircuitBreakingHotelSearchQuery(delegate, breaker);
        delegate.answer = () -> {
            try {
                Thread.sleep(5);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return HITS;
        };

        for (int i = 0; i < 10; i++) {
            assertThat(query.search(CRITERIA)).isSameAs(HITS);
        }

        assertThat(breaker.getMetrics().getNumberOfSlowSuccessfulCalls()).isEqualTo(10);
        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.OPEN);
    }

    private void openWithOutages(CircuitBreakingHotelSearchQuery query, CircuitBreaker breaker) {
        delegate.answer = OUTAGE;
        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> query.search(CRITERIA)).isInstanceOf(SearchUnavailableException.class);
        }
        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.OPEN);
    }

    @Test
    void passesHitsThroughWhileClosed() {
        delegate.answer = () -> HITS;

        assertThat(query.search(CRITERIA)).isSameAs(HITS);
        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.CLOSED);
    }

    @Test
    void outagesOpenTheBreakerThenSearchesFailFastWithoutCallingElasticsearch() {
        delegate.answer = () -> {
            throw new SearchUnavailableException("down", new RuntimeException());
        };
        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> query.search(CRITERIA)).isInstanceOf(SearchUnavailableException.class);
        }
        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.OPEN);
        int callsWhenOpened = delegate.calls;

        assertThatThrownBy(() -> query.search(CRITERIA))
                .isInstanceOf(SearchUnavailableException.class)
                .hasCauseInstanceOf(CallNotPermittedException.class)
                .hasMessageContaining("'search' is open");
        assertThat(delegate.calls).isEqualTo(callsWhenOpened);
    }

    @Test
    void otherFailuresPropagateAndNeverOpenTheBreaker() {
        delegate.answer = () -> {
            throw new IllegalStateException("bug");
        };
        for (int i = 0; i < 30; i++) {
            assertThatThrownBy(() -> query.search(CRITERIA))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessage("bug");
        }

        assertThat(breaker.getState()).isEqualTo(CircuitBreaker.State.CLOSED);
        // Ignored: neither failures nor successes in the window.
        assertThat(breaker.getMetrics().getNumberOfBufferedCalls()).isZero();
    }

    @Test
    void bindsTheBreakerStateMeterTaggedWithItsName() {
        assertThat(meters.find("resilience4j.circuitbreaker.state")
                        .tag("name", "search")
                        .tag("state", "closed")
                        .gauge())
                .isNotNull()
                .satisfies(gauge -> assertThat(gauge.value()).isEqualTo(1.0));
    }

    @Test
    void appliesTheConfiguredThresholds() {
        var config = breaker.getCircuitBreakerConfig();

        assertThat(config.getSlidingWindowType())
                .isEqualTo(io.github.resilience4j.circuitbreaker.CircuitBreakerConfig.SlidingWindowType.COUNT_BASED);
        assertThat(config.getSlidingWindowSize()).isEqualTo(20);
        assertThat(config.getMinimumNumberOfCalls()).isEqualTo(10);
        assertThat(config.getFailureRateThreshold()).isEqualTo(50f);
        assertThat(config.getSlowCallRateThreshold()).isEqualTo(50f);
        assertThat(config.getSlowCallDurationThreshold()).isEqualTo(Duration.ofSeconds(1));
        assertThat(config.getPermittedNumberOfCallsInHalfOpenState()).isEqualTo(3);
        assertThat(breaker.getName()).isEqualTo("search");
    }

    private static final class CountingQuery implements HotelSearchQuery {
        Supplier<SearchHits> answer = () -> HITS;
        int calls;

        @Override
        public SearchHits search(SearchCriteria criteria) {
            calls++;
            return answer.get();
        }
    }

    @Test
    void theSlowCallThresholdMustBeBelowTheQueryTimeout() {
        var search = new SearchProperties("hotels", true, Duration.ofSeconds(1));
        var atTimeout = new SearchBreakerProperties(50, Duration.ofSeconds(1), 50, 20, 10, Duration.ofSeconds(30), 3);
        var below = new SearchBreakerProperties(50, Duration.ofMillis(500), 50, 20, 10, Duration.ofSeconds(30), 3);

        assertThatThrownBy(() -> ElasticsearchSearchConfig.requireSlowCallBelowTimeout(search, atTimeout))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("slow-call-duration-threshold");
        assertThatCode(() -> ElasticsearchSearchConfig.requireSlowCallBelowTimeout(search, below))
                .doesNotThrowAnyException();
    }
}
