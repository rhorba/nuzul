package ma.nuzul.search.application;

/**
 * Out-port: the coarse candidate page from the search index (story 3.3). Never authoritative: the candidates are
 * re-priced and re-checked against Postgres before anyone sees them.
 */
public interface HotelSearchQuery {

    /**
     * Hotels of {@code criteria.city()} matching its stars and ALL of its amenities that have a price in the month of
     * {@code checkIn}, cheapest such price first, then by id, page {@code criteria.page()} of {@code criteria.size()}.
     *
     * <p>When {@code maxPrice} is set, a hotel is kept when at least one month the stay's nights fall in has a cheapest
     * rate at or (within half a cent) below it: a necessary condition for some room type's nightly price to be within
     * {@code maxPrice}, not a sufficient one. Likewise, when {@code minPrice} is set, a hotel is kept when at least one
     * month the stay's nights fall in has a dearest rate at or (within half a cent) above it, or when none of those
     * months has a dearest rate indexed at all (a document written before that field existed). Both bounds are exact
     * only in the caller's Postgres check.
     *
     * @throws SearchUnavailableException when the index cannot serve the request for a reason on its side (unreachable,
     *     timed out, 429, 5xx, alias missing) or is being given a rest after repeated such failures; anything else is a
     *     bug
     */
    SearchHits search(SearchCriteria criteria);
}
