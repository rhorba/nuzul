package ma.nuzul.catalog.application;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.hibernate.validator.constraints.time.DurationMin;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * {@code app.photo.*} (story 5.3): hotel photo uploads.
 *
 * @param presignTtl how long a presigned PUT URL stays valid
 * @param maxBytes largest photo accepted, signed into the PUT as its exact Content-Length
 * @param maxPerHotel most confirmed photos one hotel may have
 * @param cdnBaseUrl where photos are served from (CloudFront in production, MinIO's bucket URL locally); a trailing
 *     slash is dropped
 */
@Validated
@ConfigurationProperties("app.photo")
public record PhotoProperties(
        @DefaultValue("PT5M") @NotNull @DurationMin(seconds = 1)
        Duration presignTtl,

        @DefaultValue("5242880") @Min(1) long maxBytes,
        @DefaultValue("30") @Min(1) int maxPerHotel,
        @NotBlank String cdnBaseUrl) {

    public PhotoProperties {
        while (cdnBaseUrl != null && cdnBaseUrl.endsWith("/")) {
            cdnBaseUrl = cdnBaseUrl.substring(0, cdnBaseUrl.length() - 1);
        }
    }

    /** The public URL of a photo object. */
    public String urlOf(String objectKey) {
        return cdnBaseUrl + "/" + objectKey;
    }
}
