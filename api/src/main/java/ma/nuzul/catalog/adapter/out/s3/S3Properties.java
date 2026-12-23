package ma.nuzul.catalog.adapter.out.s3;

import jakarta.validation.constraints.NotBlank;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * {@code app.s3.*} (story 5.3): the photo bucket.
 *
 * @param endpoint blank on AWS; set (MinIO locally) to override the endpoint with path-style addressing
 * @param accessKeyId with {@code secretAccessKey}, static credentials; both blank means the SDK's default provider
 *     chain (environment, profile, instance role)
 */
@Validated
@ConfigurationProperties("app.s3")
public record S3Properties(
        @NotBlank String bucket,
        @NotBlank String region,
        @Nullable String endpoint,
        @Nullable String accessKeyId,
        @Nullable String secretAccessKey) {

    boolean hasEndpoint() {
        return endpoint != null && !endpoint.isBlank();
    }

    boolean hasStaticCredentials() {
        return accessKeyId != null && !accessKeyId.isBlank() && secretAccessKey != null && !secretAccessKey.isBlank();
    }
}
