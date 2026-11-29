package ma.nuzul.search.application;

import java.util.List;

/**
 * One page of search results (story 3.3).
 *
 * @param items may be shorter than {@code size} even when {@code hasMore}: hotels whose rooms are all taken, too small
 *     or outside the price range are dropped after the page was cut
 * @param hasMore true when the candidate source (index, or Postgres when degraded) has hotels after this page
 * @param degraded true when the search index was unavailable: the page comes from Postgres, ordered by name, and the
 *     amenity filter was not applied
 */
public record SearchResult(List<SearchResultItem> items, int page, int size, boolean hasMore, boolean degraded) {

    public SearchResult {
        items = List.copyOf(items);
    }
}
