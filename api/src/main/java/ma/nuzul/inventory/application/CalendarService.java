package ma.nuzul.inventory.application;

import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import ma.nuzul.catalog.RoomTypeOwnership;
import ma.nuzul.inventory.domain.BookingWindow;
import ma.nuzul.inventory.domain.CalendarNight;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Checks in the same order as {@link InventoryAdminService}: range shape (both ends, to after from, at most
 * {@value BookingWindow#DAYS} nights), ownership (404 before anything about the room type is revealed), then the
 * booking window, whose refusal lists the out-of-window ends (from, and/or the last night to - 1).
 */
@Service
@Transactional(readOnly = true)
class CalendarService implements ReadCalendarUseCase {

    static final String ROOM_TYPE_NOT_FOUND = InventoryAdminService.ROOM_TYPE_NOT_FOUND;

    private final CalendarQueryPort query;
    private final RoomTypeOwnership ownership;
    private final Clock clock;

    CalendarService(CalendarQueryPort query, RoomTypeOwnership ownership, Clock clock) {
        this.query = query;
        this.ownership = ownership;
        this.clock = clock;
    }

    @Override
    public List<CalendarNight> calendar(String ownerSub, UUID roomTypeId, LocalDate from, LocalDate to) {
        if (from == null || to == null) {
            throw new DomainValidationException("from and to are required");
        }
        if (!to.isAfter(from)) {
            throw new DomainValidationException("to must be after from");
        }
        if (ChronoUnit.DAYS.between(from, to) > BookingWindow.DAYS) {
            throw new DomainValidationException("at most " + BookingWindow.DAYS + " nights per request");
        }
        if (!ownership.isOwnedBy(roomTypeId, ownerSub)) {
            throw new NotFoundException(ROOM_TYPE_NOT_FOUND, "Room type " + roomTypeId + " not found");
        }
        new BookingWindow(LocalDate.now(clock))
                .requireContains(Stream.of(from, to.minusDays(1)).distinct().toList());
        return query.calendar(roomTypeId, from, to);
    }
}
