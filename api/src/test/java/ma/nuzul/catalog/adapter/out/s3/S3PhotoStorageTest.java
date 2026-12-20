package ma.nuzul.catalog.adapter.out.s3;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.CopyObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/** The S3 adapter's configuration choices and error mapping; HotelPhotoIT runs it against a real MinIO. */
class S3PhotoStorageTest {

    private static final S3Properties MINIO =
            new S3Properties("nuzul-photos", "eu-west-3", "http://localhost:9000", "key", "secret");
    private static final S3Properties AWS = new S3Properties("nuzul-photos", "eu-west-3", " ", "", null);
    private static final S3Properties AWS_WITH_KEYS =
            new S3Properties("nuzul-photos", "eu-west-3", "", "key", "secret");

    @Test
    void staticCredentialsOnlyWhenBothKeysAreSet() {
        assertThat(S3Config.credentials(MINIO))
                .isInstanceOf(StaticCredentialsProvider.class)
                .extracting(p -> p.resolveCredentials())
                .isEqualTo(AwsBasicCredentials.create("key", "secret"));
        assertThat(S3Config.credentials(AWS)).isInstanceOf(DefaultCredentialsProvider.class);
        assertThat(S3Config.credentials(new S3Properties("b", "r", null, "key", " ")))
                .isInstanceOf(DefaultCredentialsProvider.class);
        assertThat(MINIO.hasEndpoint()).isTrue();
        assertThat(AWS.hasEndpoint()).isFalse();
        assertThat(new S3Properties("b", "r", null, null, null).hasEndpoint()).isFalse();
    }

    @Test
    void anAwsConfigurationBuildsVirtualHostedUrls() {
        try (S3Presigner presigner = new S3Config().s3Presigner(AWS_WITH_KEYS);
                S3Client client = new S3Config().s3Client(AWS_WITH_KEYS)) {
            var storage = new S3PhotoStorage(client, presigner, AWS_WITH_KEYS);

            var upload = storage.presignPut("hotels/h/k.png", "image/png", 1000, Duration.ofMinutes(5));

            assertThat(upload.url()).startsWith("https://nuzul-photos.s3.eu-west-3.amazonaws.com/hotels/h/k.png?");
            assertThat(upload.url()).contains("X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost&");
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void headMapsAnyNotFoundToEmptyAndRethrowsOtherFailures() {
        S3Client s3 = mock(S3Client.class);
        var storage = new S3PhotoStorage(s3, mock(S3Presigner.class), MINIO);
        S3Exception notFound =
                (S3Exception) S3Exception.builder().statusCode(404).build();
        S3Exception denied = (S3Exception) S3Exception.builder().statusCode(403).build();
        when(s3.headObject(any(Consumer.class))).thenThrow(notFound).thenThrow(denied);

        assertThat(storage.head("k")).isEmpty();
        assertThatThrownBy(() -> storage.head("k")).isSameAs(denied);
    }

    @Test
    @SuppressWarnings("unchecked")
    void copyReportsAMissingSourceAsFalseAndRethrowsOtherFailures() {
        S3Client s3 = mock(S3Client.class);
        var storage = new S3PhotoStorage(s3, mock(S3Presigner.class), MINIO);
        S3Exception notFound =
                (S3Exception) S3Exception.builder().statusCode(404).build();
        S3Exception denied = (S3Exception) S3Exception.builder().statusCode(403).build();
        when(s3.copyObject(any(Consumer.class)))
                .thenReturn(CopyObjectResponse.builder().build())
                .thenThrow(NoSuchKeyException.builder().build())
                .thenThrow(notFound)
                .thenThrow(denied);

        assertThat(storage.copy("uploads/k", "k")).isTrue();
        assertThat(storage.copy("uploads/k", "k")).isFalse();
        assertThat(storage.copy("uploads/k", "k")).isFalse();
        assertThatThrownBy(() -> storage.copy("uploads/k", "k")).isSameAs(denied);
    }
}
