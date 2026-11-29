package ma.nuzul.catalog;

import java.util.UUID;

/**
 * A room type and how many guests it sleeps, as search reads it to match a party to a hotel.
 *
 * @param capacity guests per room, at least 1
 */
public record RoomTypeCapacity(UUID roomTypeId, int capacity) {}
