package ma.nuzul.inventory.application;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.domain.CalendarNight;

/** Out-port for the admin calendar: room_inventory and rate read together, night by night. Reads only. */
public interface CalendarQueryPort {

    /**
     * Every night of [from, toExclusive), ascending, including nights with neither an inventory row nor a rate (those
     * come back with null total, price and refundable, and reserved 0).
     */
    List<CalendarNight> calendar(UUID roomTypeId, LocalDate from, LocalDate toExclusive);
}
