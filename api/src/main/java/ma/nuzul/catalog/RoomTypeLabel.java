package ma.nuzul.catalog;

import java.util.UUID;

/**
 * The names a guest's reservation shows for its room type and hotel (story 4.4): only labels, read-only and detached,
 * whatever the hotel's status.
 */
public record RoomTypeLabel(UUID roomTypeId, String roomTypeName, UUID hotelId, String hotelName, String hotelCity) {}
