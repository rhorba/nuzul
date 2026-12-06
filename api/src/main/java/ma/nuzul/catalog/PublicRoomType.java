package ma.nuzul.catalog;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A room type as a guest sees it on the hotel page (story 4.3).
 *
 * @param capacity guests per room, at least 1
 * @param bedConfig free text such as "1 double bed", null when not given
 */
public record PublicRoomType(
        UUID roomTypeId,
        String name,
        int capacity,
        @Nullable String bedConfig) {}
