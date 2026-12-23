package ma.nuzul.catalog.application;

import java.time.Instant;
import java.util.Map;

/**
 * A presigned upload handed to the admin's browser: PUT the file to {@code url} with exactly {@code headers}, before
 * {@code expiresAt}, then confirm {@code key}.
 */
public record PhotoUpload(String key, String url, String method, Map<String, String> headers, Instant expiresAt) {

    public PhotoUpload {
        headers = Map.copyOf(headers);
    }
}
