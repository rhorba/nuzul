package ma.nuzul.search.adapter.out.elasticsearch;

import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import ma.nuzul.search.application.HotelSearchQuery;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchHits;
import ma.nuzul.search.application.SearchUnavailableException;

/**
 * Puts the {@code search} circuit breaker in front of the index query (story 3.3), so the application sees one failure
 * type for "the index cannot serve this": {@link SearchUnavailableException}, whether Elasticsearch failed or the open
 * breaker refused to call it ({@link CallNotPermittedException} is translated). The breaker lives here, not in
 * {@code SearchService}, to keep Resilience4j out of the application layer; the service only knows the port.
 *
 * <p>The breaker is expected to record {@link SearchUnavailableException} only and ignore everything else (see
 * {@link SearchBreakerConfig}): a malformed query is our bug, and must neither open the breaker nor be hidden by it.
 */
class CircuitBreakingHotelSearchQuery implements HotelSearchQuery {

    private final HotelSearchQuery delegate;
    private final CircuitBreaker breaker;

    CircuitBreakingHotelSearchQuery(HotelSearchQuery delegate, CircuitBreaker breaker) {
        this.delegate = delegate;
        this.breaker = breaker;
    }

    @Override
    public SearchHits search(SearchCriteria criteria) {
        try {
            return breaker.executeSupplier(() -> delegate.search(criteria));
        } catch (CallNotPermittedException e) {
            throw new SearchUnavailableException("Search circuit breaker '" + breaker.getName() + "' is open", e);
        }
    }
}
