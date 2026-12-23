package ma.nuzul.catalog.application;

import java.time.Instant;
import java.util.UUID;
import ma.nuzul.catalog.domain.HotelPhoto;

/** A confirmed photo as the admin API shows it, with its public URL. */
public record PhotoView(UUID id, String url, String contentType, long sizeBytes, Instant createdAt) {

    static PhotoView of(HotelPhoto photo, PhotoProperties properties) {
        return new PhotoView(
                photo.id(),
                properties.urlOf(photo.objectKey()),
                photo.type().mediaType(),
                photo.sizeBytes(),
                photo.createdAt());
    }
}
