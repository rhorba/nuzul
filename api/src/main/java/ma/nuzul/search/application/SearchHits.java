package ma.nuzul.search.application;

import java.util.List;

/**
 * One page of index hits for a {@link SearchCriteria} (story 3.3).
 *
 * @param hotels at most {@code size} documents, in the index's order (cheapest month price first, then id)
 * @param hasMore true when at least one more hotel matches after this page
 */
public record SearchHits(List<HotelDocument> hotels, boolean hasMore) {

    public SearchHits {
        hotels = List.copyOf(hotels);
    }
}
