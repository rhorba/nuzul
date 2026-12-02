package ma.nuzul.inventory.application;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.StayNight;

/** Out-port for the hotel page: reads room_inventory and rate together, like {@link StayAvailabilityPort}. */
public interface StayNightsPort {

    /**
     * The nights of [checkIn, checkOut) that have an inventory row, a rate or both, for the given room types, in no
     * particular order. A night with neither is absent.
     */
    List<RoomTypeNight> nights(Collection<UUID> roomTypeIds, LocalDate checkIn, LocalDate checkOut);

    /** One row of {@link #nights}. */
    record RoomTypeNight(UUID roomTypeId, StayNight night) {}
}
