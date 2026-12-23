package ma.nuzul.catalog.adapter.in.web;

import java.time.Instant;
import java.util.UUID;
import ma.nuzul.catalog.application.PhotoView;

record PhotoResponse(UUID id, String url, String contentType, long sizeBytes, Instant createdAt) {

    static PhotoResponse from(PhotoView p) {
        return new PhotoResponse(p.id(), p.url(), p.contentType(), p.sizeBytes(), p.createdAt());
    }
}
