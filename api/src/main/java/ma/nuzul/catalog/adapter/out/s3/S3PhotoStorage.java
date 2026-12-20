package ma.nuzul.catalog.adapter.out.s3;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import ma.nuzul.catalog.application.PhotoStoragePort;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.MetadataDirective;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;

/**
 * {@link PhotoStoragePort} on S3 (MinIO locally), in the {@code app.s3.bucket} bucket. A presigned PUT has no
 * content-length-range condition, so Content-Length is signed instead: S3 then refuses a body of any other size, and
 * the signed Content-Type likewise. The browser must send exactly the returned headers.
 */
@Component
class S3PhotoStorage implements PhotoStoragePort {

    private final S3Client s3;
    private final S3Presigner presigner;
    private final String bucket;

    S3PhotoStorage(S3Client s3, S3Presigner presigner, S3Properties properties) {
        this.s3 = s3;
        this.presigner = presigner;
        this.bucket = properties.bucket();
    }

    @Override
    public PresignedUpload presignPut(String key, String contentType, long sizeBytes, Duration ttl) {
        PutObjectRequest put = PutObjectRequest.builder()
                .bucket(bucket)
                .key(key)
                .contentType(contentType)
                .contentLength(sizeBytes)
                .build();
        PresignedPutObjectRequest signed =
                presigner.presignPutObject(r -> r.signatureDuration(ttl).putObjectRequest(put));
        return new PresignedUpload(
                signed.url().toString(),
                Map.of("Content-Type", contentType, "Content-Length", Long.toString(sizeBytes)),
                signed.expiration());
    }

    @Override
    public Optional<StoredObject> head(String key) {
        try {
            HeadObjectResponse head = s3.headObject(r -> r.bucket(bucket).key(key));
            return Optional.of(new StoredObject(head.contentType(), head.contentLength()));
        } catch (NoSuchKeyException e) {
            return Optional.empty();
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                return Optional.empty();
            }
            throw e;
        }
    }

    @Override
    public boolean copy(String sourceKey, String targetKey) {
        try {
            s3.copyObject(r -> r.sourceBucket(bucket)
                    .sourceKey(sourceKey)
                    .destinationBucket(bucket)
                    .destinationKey(targetKey)
                    .metadataDirective(MetadataDirective.COPY));
            return true;
        } catch (NoSuchKeyException e) {
            return false;
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                return false;
            }
            throw e;
        }
    }

    @Override
    public void delete(String key) {
        s3.deleteObject(r -> r.bucket(bucket).key(key));
    }
}
