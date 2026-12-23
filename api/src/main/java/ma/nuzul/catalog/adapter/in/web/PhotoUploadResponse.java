package ma.nuzul.catalog.adapter.in.web;

import java.time.Instant;
import java.util.Map;
import ma.nuzul.catalog.application.PhotoUpload;

record PhotoUploadResponse(String key, String url, String method, Map<String, String> headers, Instant expiresAt) {

    static PhotoUploadResponse from(PhotoUpload u) {
        return new PhotoUploadResponse(u.key(), u.url(), u.method(), u.headers(), u.expiresAt());
    }
}
