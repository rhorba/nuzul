package ma.nuzul.catalog.application;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.catalog.application.HotelPhotoRepositoryPort.InsertOutcome;
import ma.nuzul.catalog.application.PhotoStoragePort.PresignedUpload;
import ma.nuzul.catalog.application.PhotoStoragePort.StoredObject;
import ma.nuzul.catalog.domain.HotelPhoto;
import ma.nuzul.catalog.domain.PhotoKey;
import ma.nuzul.catalog.domain.PhotoKey.Upload;
import ma.nuzul.catalog.domain.PhotoType;
import ma.nuzul.shared.error.ConflictException;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import ma.nuzul.shared.error.UnprocessableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Hotel photos straight to S3 (story 5.3). Every operation first loads the hotel through the owner-scoped finder
 * (HOTEL_NOT_FOUND otherwise), before anything is signed, read from S3 or written.
 *
 * <ul>
 *   <li>Presign writes nothing: it signs a PUT for a server-generated upload key ({@code uploads/hotels/...}), with
 *       the type and exact size signed in.
 *   <li>Confirm trusts nothing the client says but the key: it must have the generated upload shape under this hotel,
 *       and HeadObject must show an object whose type matches the key and whose size is within the cap. Only then is
 *       the upload copied to its final key ({@code hotels/...}), the row inserted (duplicate and cap checks serialized
 *       per hotel) and the upload deleted. A presigned PUT replayed after confirm can only rewrite the throwaway
 *       upload key, which the bucket lifecycle expires; the confirmed photo is never named by any presigned URL.
 *   <li>Delete removes the row first, then the object.
 * </ul>
 *
 * <p>Not transactional: S3 calls must not hold a database connection. The one multi-statement write (cap check and
 * insert) is transactional inside the repository.
 */
@Service
class HotelPhotoService implements ManageHotelPhotosUseCase {

    static final String PHOTO_NOT_FOUND = "PHOTO_NOT_FOUND";
    static final String PHOTO_LIMIT_REACHED = "PHOTO_LIMIT_REACHED";
    static final String PHOTO_ALREADY_CONFIRMED = "PHOTO_ALREADY_CONFIRMED";
    static final String PHOTO_NOT_UPLOADED = "PHOTO_NOT_UPLOADED";
    static final String PHOTO_UPLOAD_MISMATCH = "PHOTO_UPLOAD_MISMATCH";

    private static final Logger log = LoggerFactory.getLogger(HotelPhotoService.class);

    private final HotelRepositoryPort hotels;
    private final HotelPhotoRepositoryPort photos;
    private final PhotoStoragePort storage;
    private final PhotoProperties properties;
    private final Clock clock;

    HotelPhotoService(
            HotelRepositoryPort hotels,
            HotelPhotoRepositoryPort photos,
            PhotoStoragePort storage,
            PhotoProperties properties,
            Clock clock) {
        this.hotels = hotels;
        this.photos = photos;
        this.storage = storage;
        this.properties = properties;
        this.clock = clock;
    }

    @Override
    public PhotoUpload presign(String ownerSub, UUID hotelId, String contentType, long sizeBytes) {
        requireOwnHotel(ownerSub, hotelId);
        PhotoType type = PhotoType.ofMediaType(contentType)
                .orElseThrow(() ->
                        new DomainValidationException("contentType must be one of image/jpeg, image/png, image/webp"));
        if (sizeBytes < 1 || sizeBytes > properties.maxBytes()) {
            throw new DomainValidationException("sizeBytes must be between 1 and " + properties.maxBytes());
        }
        requireBelowCap(hotelId);
        String key = PhotoKey.generateUpload(hotelId, type);
        PresignedUpload signed = storage.presignPut(key, type.mediaType(), sizeBytes, properties.presignTtl());
        return new PhotoUpload(key, signed.url(), "PUT", signed.headers(), signed.expiresAt());
    }

    @Override
    public PhotoView confirm(String ownerSub, UUID hotelId, String key) {
        requireOwnHotel(ownerSub, hotelId);
        Upload upload = PhotoKey.parseUpload(hotelId, key)
                .orElseThrow(() -> new DomainValidationException("key is not an upload key of hotel " + hotelId));
        PhotoType type = upload.type();
        String finalKey = upload.finalKey();
        if (photos.existsByKey(finalKey)) {
            throw alreadyConfirmed(key);
        }
        requireBelowCap(hotelId);
        StoredObject stored = storage.head(key)
                .orElseThrow(() -> new UnprocessableException(
                        PHOTO_NOT_UPLOADED, "Nothing was uploaded under " + key, Map.of("key", key)));
        if (!type.mediaType().equals(stored.contentType())
                || stored.contentLength() < 1
                || stored.contentLength() > properties.maxBytes()) {
            throw new UnprocessableException(
                    PHOTO_UPLOAD_MISMATCH,
                    "The uploaded object does not match a " + type.mediaType() + " photo of at most "
                            + properties.maxBytes() + " bytes",
                    Map.of("key", key));
        }
        if (!storage.copy(key, finalKey)) {
            // The upload vanished after the HEAD: a concurrent confirm of the same key won and deleted it.
            if (photos.existsByKey(finalKey)) {
                throw alreadyConfirmed(key);
            }
            throw new UnprocessableException(
                    PHOTO_NOT_UPLOADED, "Nothing was uploaded under " + key, Map.of("key", key));
        }
        // Postgres keeps microseconds; truncating keeps the returned value equal to the stored one.
        Instant now = Instant.now(clock).truncatedTo(ChronoUnit.MICROS);
        HotelPhoto photo = new HotelPhoto(UUID.randomUUID(), hotelId, finalKey, type, stored.contentLength(), now);
        InsertOutcome outcome;
        try {
            outcome = photos.insertWithinCap(photo, properties.maxPerHotel());
        } catch (RuntimeException e) {
            // Usually no row points at the copy and nothing under hotels/ ever expires, so delete it. But the row can
            // exist anyway (a concurrent confirm of the same key committed, or this COMMIT succeeded and only its
            // acknowledgement was lost): then the copy is a live photo and stays.
            if (!rowExistsQuietly(finalKey)) {
                deleteObjectQuietly(finalKey);
            }
            throw e;
        }
        if (outcome == InsertOutcome.DUPLICATE_KEY) {
            // A concurrent confirm of the same key won: its row points at this final key, so never delete it.
            throw alreadyConfirmed(key);
        }
        if (outcome == InsertOutcome.CAP_REACHED) {
            // Another photo took the last slot meanwhile. Nothing under hotels/ ever expires: delete the copy now.
            deleteObjectQuietly(finalKey);
            throw limitReached();
        }
        // The upload has served its purpose; if this delete fails, the lifecycle rule expires it within a day.
        deleteObjectQuietly(key);
        return PhotoView.of(photo, properties);
    }

    @Override
    public List<PhotoView> list(String ownerSub, UUID hotelId) {
        requireOwnHotel(ownerSub, hotelId);
        return photos.findAllByHotel(hotelId).stream()
                .map(p -> PhotoView.of(p, properties))
                .toList();
    }

    @Override
    public void delete(String ownerSub, UUID hotelId, UUID photoId) {
        requireOwnHotel(ownerSub, hotelId);
        HotelPhoto photo = photos.findByIdAndHotel(photoId, hotelId)
                .orElseThrow(() -> new NotFoundException(PHOTO_NOT_FOUND, "Photo " + photoId + " not found"));
        if (!photos.delete(photo.id(), hotelId)) {
            throw new NotFoundException(PHOTO_NOT_FOUND, "Photo " + photoId + " not found");
        }
        // Accepted race: a re-confirm of this photo's upload key while its upload object still exists can re-create it.
        // The row is gone, so the photo is gone for every reader. If S3 fails now the object is orphaned: harmless
        // (its key is random and no longer listed anywhere), so the delete still succeeds and only a WARN remains.
        deleteObjectQuietly(photo.objectKey());
    }

    private void deleteObjectQuietly(String key) {
        try {
            storage.delete(key);
        } catch (RuntimeException e) {
            log.warn("Photo object {} could not be deleted and is left orphaned: {}", key, e.toString());
        }
    }

    /** Whether a row points at the key; true when the database cannot tell (keeping an orphan beats losing a photo). */
    private boolean rowExistsQuietly(String finalKey) {
        try {
            return photos.existsByKey(finalKey);
        } catch (RuntimeException e) {
            log.warn("Could not check photo {} after a failed insert; keeping its object: {}", finalKey, e.toString());
            return true;
        }
    }

    private void requireBelowCap(UUID hotelId) {
        if (photos.countByHotel(hotelId) >= properties.maxPerHotel()) {
            throw limitReached();
        }
    }

    private ConflictException limitReached() {
        return new ConflictException(
                PHOTO_LIMIT_REACHED,
                "A hotel can have at most " + properties.maxPerHotel() + " photos",
                Map.of("maxPerHotel", properties.maxPerHotel()));
    }

    private static ConflictException alreadyConfirmed(String key) {
        return new ConflictException(PHOTO_ALREADY_CONFIRMED, "Photo " + key + " is already confirmed", Map.of());
    }

    private void requireOwnHotel(String ownerSub, UUID hotelId) {
        if (hotels.findByIdAndOwner(hotelId, ownerSub).isEmpty()) {
            throw new NotFoundException(HotelAdminService.HOTEL_NOT_FOUND, "Hotel " + hotelId + " not found");
        }
    }
}
