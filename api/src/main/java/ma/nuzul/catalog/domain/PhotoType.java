package ma.nuzul.catalog.domain;

import java.util.Arrays;
import java.util.Optional;

/**
 * The image types a hotel photo may have (story 5.3), with the extension its object key ends in. The {@code
 * hotel_photo.content_type} CHECK allows exactly these media types.
 */
public enum PhotoType {
    JPEG("image/jpeg", "jpg"),
    PNG("image/png", "png"),
    WEBP("image/webp", "webp");

    private final String mediaType;
    private final String extension;

    PhotoType(String mediaType, String extension) {
        this.mediaType = mediaType;
        this.extension = extension;
    }

    public String mediaType() {
        return mediaType;
    }

    public String extension() {
        return extension;
    }

    /** Exact match on the media type (no parameters, no case folding: the signed header must be byte-identical). */
    public static Optional<PhotoType> ofMediaType(String mediaType) {
        return Arrays.stream(values())
                .filter(t -> t.mediaType.equals(mediaType))
                .findFirst();
    }

    static Optional<PhotoType> ofExtension(String extension) {
        return Arrays.stream(values())
                .filter(t -> t.extension.equals(extension))
                .findFirst();
    }
}
