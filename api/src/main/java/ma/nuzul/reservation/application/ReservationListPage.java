package ma.nuzul.reservation.application;

import java.util.List;

/**
 * One page of a guest's reservations (story 4.5).
 *
 * @param hasMore true when at least one more reservation of the scope follows this page
 */
public record ReservationListPage(List<ReservationListItem> items, int page, int size, boolean hasMore) {}
