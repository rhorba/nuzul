package ma.nuzul.catalog.application;

import java.util.List;
import java.util.UUID;

/**
 * In-port: a hotel admin uploads, lists and deletes the photos of their own hotels (story 5.3). A hotel owned by
 * someone else behaves like one that does not exist (HOTEL_NOT_FOUND), and nothing is signed, stored or written for
 * it.
 */
public interface ManageHotelPhotosUseCase {

    /** Signs a PUT for a new photo; writes nothing. */
    PhotoUpload presign(String ownerSub, UUID hotelId, String contentType, long sizeBytes);

    /** Records an uploaded photo once the store confirms it matches what was signed. */
    PhotoView confirm(String ownerSub, UUID hotelId, String key);

    /** Oldest first; bounded by the per-hotel cap, so not paginated. */
    List<PhotoView> list(String ownerSub, UUID hotelId);

    void delete(String ownerSub, UUID hotelId, UUID photoId);
}
