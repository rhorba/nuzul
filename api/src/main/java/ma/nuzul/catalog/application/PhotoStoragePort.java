package ma.nuzul.catalog.application;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;

/** Out-port: the object store that holds photo bytes (S3, MinIO locally). Keys are always server-generated. */
public interface PhotoStoragePort {

    /**
     * A PUT URL for exactly this key, content type and size. Content-Type and Content-Length are signed, so a PUT with
     * another type or size is refused by the store. Signing is local: nothing is written anywhere.
     */
    PresignedUpload presignPut(String key, String contentType, long sizeBytes, Duration ttl);

    /** What the store holds under the key, or empty when there is no such object. */
    Optional<StoredObject> head(String key);

    /**
     * Copies the object to {@code targetKey} server-side, keeping its Content-Type and metadata; the target is
     * overwritten when it exists.
     *
     * @return false when there is no object under {@code sourceKey} (nothing is copied)
     */
    boolean copy(String sourceKey, String targetKey);

    /** Deletes the object; deleting a missing object is not an error. */
    void delete(String key);

    /**
     * @param headers the headers the client must send with the PUT, exactly as given
     */
    record PresignedUpload(String url, Map<String, String> headers, Instant expiresAt) {

        public PresignedUpload {
            headers = Map.copyOf(headers);
        }
    }

    /** @param contentType null when the object has none */
    record StoredObject(String contentType, long contentLength) {}
}
