package ma.nuzul.search.application;

/** In-port: public hotel search with exact prices and live availability (story 3.3). */
public interface SearchUseCase {

    /**
     * One page of hotels that can take the whole party for the whole stay, each with its cheapest fitting room type.
     * When the search index is unavailable the page comes from Postgres instead, marked {@code degraded}.
     */
    SearchResult search(SearchCriteria criteria);
}
