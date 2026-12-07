package ma.nuzul.reservation.application;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import ma.nuzul.catalog.RoomTypeLabel;
import ma.nuzul.catalog.RoomTypeLabels;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailHotel;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailRoomType;
import ma.nuzul.reservation.domain.Reservation;
import ma.nuzul.shared.error.DomainValidationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Two reads in one read-only transaction: one page of the guest's reservations, scoped to the guest and split by
 * {@link ReservationScope} in SQL, fetching {@code size + 1} rows to know {@code hasMore}; then the names of every room
 * type on the page in one call to catalog's {@link RoomTypeLabels} (no per-row query). "Now" and "today" come from the
 * shared Clock. No cache.
 */
@Service
class ListReservationsService implements ListReservationsUseCase {

    private final ReservationRepositoryPort reservations;
    private final RoomTypeLabels labels;
    private final Clock clock;

    ListReservationsService(ReservationRepositoryPort reservations, RoomTypeLabels labels, Clock clock) {
        this.reservations = reservations;
        this.labels = labels;
        this.clock = clock;
    }

    @Override
    @Transactional(readOnly = true)
    public ReservationListPage list(String guestSub, ReservationScope scope, int page, int size) {
        if (guestSub == null) {
            throw new DomainValidationException("guest is required");
        }
        if (scope == null) {
            throw new DomainValidationException("scope is required");
        }
        if (page < 0) {
            throw new DomainValidationException("page must be at least 0");
        }
        if (size < 1 || size > MAX_SIZE) {
            throw new DomainValidationException("size must be between 1 and " + MAX_SIZE);
        }
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, clock.getZone());
        List<Reservation> rows =
                reservations.findPageForGuest(guestSub, scope, today, now, (long) page * size, size + 1);
        boolean hasMore = rows.size() > size;
        List<Reservation> shown = hasMore ? rows.subList(0, size) : rows;

        Set<UUID> roomTypeIds = shown.stream().map(Reservation::roomTypeId).collect(Collectors.toSet());
        Map<UUID, RoomTypeLabel> names = labels.findAll(roomTypeIds);
        List<ReservationListItem> items =
                shown.stream().map(r -> item(r, names)).toList();
        return new ReservationListPage(items, page, size, hasMore);
    }

    private static ReservationListItem item(Reservation r, Map<UUID, RoomTypeLabel> names) {
        // room_type_id is a foreign key and catalog never deletes room types: a miss is a broken invariant, not a 404.
        RoomTypeLabel label = names.get(r.roomTypeId());
        if (label == null) {
            throw new IllegalStateException(
                    "Room type " + r.roomTypeId() + " of reservation " + r.id() + " not found in catalog");
        }
        return new ReservationListItem(
                r.id(),
                r.status(),
                r.checkIn(),
                r.checkOut(),
                r.rooms(),
                r.totalMad(),
                r.holdExpiresAt(),
                new ReservationDetailHotel(label.hotelId(), label.hotelName(), label.hotelCity()),
                new ReservationDetailRoomType(label.roomTypeId(), label.roomTypeName()));
    }
}
