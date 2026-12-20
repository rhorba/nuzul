package ma.nuzul.catalog.domain;

import java.time.Instant;
import java.util.UUID;

/**
 * A confirmed photo of a hotel (story 5.3): the bytes live in S3 under {@code objectKey}, this is the record of them.
 *
 * @param sizeBytes as S3 reported it on confirm
 */
public record HotelPhoto(UUID id, UUID hotelId, String objectKey, PhotoType type, long sizeBytes, Instant createdAt) {}
