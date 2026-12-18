package ma.nuzul.inventory.application;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.domain.CalendarNight;

/**
 * In-port: a hotel admin reads the per-night totals, reservations and rates of one of their own room types over
 * [from, to), at most the booking window. A room type owned by someone else behaves like one that does not exist
 * (ROOM_TYPE_NOT_FOUND).
 */
public interface ReadCalendarUseCase {

    /** One entry per night of [from, to), ascending, nights with no row included. */
    List<CalendarNight> calendar(String ownerSub, UUID roomTypeId, LocalDate from, LocalDate to);
}
