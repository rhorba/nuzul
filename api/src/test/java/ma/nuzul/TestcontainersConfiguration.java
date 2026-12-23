package ma.nuzul;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.stream.Stream;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.MinIOContainer;
import org.testcontainers.elasticsearch.ElasticsearchContainer;
import org.testcontainers.images.builder.ImageFromDockerfile;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Runs the same Postgres image as compose (deploy/postgres: Postgres 16 + pg_partman, bgw configured in the
 * image's postgresql.conf), so the V1 migration behaves in tests exactly as it does locally.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    /** Must match pg_partman_bgw.dbname / role baked into the image. */
    static final String DB = "nuzul";

    /** Works whether tests run from api/ (Maven, CI) or the repo root (some IDE run configs). */
    static Path postgresDockerfile() {
        return Stream.of(Path.of("..", "deploy", "postgres", "Dockerfile"), Path.of("deploy", "postgres", "Dockerfile"))
                .filter(Files::isRegularFile)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("deploy/postgres/Dockerfile not found from "
                        + Path.of("").toAbsolutePath()));
    }

    /** Built once per machine and cached by Docker (deleteOnExit=false). */
    static DockerImageName nuzulPostgresImage() {
        String image = new ImageFromDockerfile("nuzul-postgres:test", false)
                .withDockerfile(postgresDockerfile())
                .get();
        return DockerImageName.parse(image).asCompatibleSubstituteFor("postgres");
    }

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(nuzulPostgresImage())
                .withDatabaseName(DB)
                .withUsername(DB);
    }

    /** The idempotency cache (story 2.1). Same image as compose.yaml. */
    @Bean
    @ServiceConnection(name = "redis")
    GenericContainer<?> redisContainer() {
        return new GenericContainer<>(DockerImageName.parse("redis:7.4.12-alpine")).withExposedPorts(6379);
    }

    /** The outbox relay's broker (story 3.1). Same image as compose.yaml (KRaft, single node). */
    @Bean
    @ServiceConnection
    KafkaContainer kafkaContainer() {
        return new KafkaContainer(DockerImageName.parse("apache/kafka:4.4.0"));
    }

    /**
     * The hotel search index (story 3.2), security off as in compose. Major version 9 because Boot 4.1's
     * elasticsearch-java 9.4.8 client sends {@code compatible-with=9}, which 8.x servers refuse.
     *
     * <p>One container per test JVM, not per context: each cached Spring test context would otherwise start its own
     * (~800 MB), and the suite's dozen contexts exhaust Docker's memory. Boot closes container beans when a context
     * closes, so stop() is a no-op here and Ryuk removes the container when the JVM exits. start() on a running
     * container does nothing, so every context reuses it. Indices and the alias therefore outlive each test class: an
     * IT that needs a clean index wipes it itself, and an IT that needs the alias calls {@code ensureAliasExists()} in
     * its own setup (an earlier class may have deleted it after this context's startup bootstrap ran).
     */
    private static final ElasticsearchContainer ELASTICSEARCH =
            new ElasticsearchContainer(DockerImageName.parse("elasticsearch:9.4.8")
                    .asCompatibleSubstituteFor("docker.elastic.co/elasticsearch/elasticsearch")) {
                @Override
                public void stop() {
                    // shared by every context of this JVM; Ryuk stops it
                }
            }.withEnv("xpack.security.enabled", "false")
                    .withEnv("ES_JAVA_OPTS", "-Xms512m -Xmx512m")
                    // A cold start on a freshly booted Docker VM takes 40-60+ s, past the 60 s default wait.
                    .withStartupTimeout(Duration.ofMinutes(3));

    @Bean
    @ServiceConnection
    ElasticsearchContainer elasticsearchContainer() {
        return ELASTICSEARCH;
    }

    /**
     * The guest email SMTP server (story 3.4): Mailpit, as in compose (SMTP 1025, HTTP API 8025). Boot has no service
     * connection for mail, so {@link #mailpitProperties} points {@code spring.mail.host/port} at it. Like
     * Elasticsearch, one container per test JVM shared by every context (~30 MB, so cheap enough to start even for
     * contexts that never send): the inbox outlives each test class, and a test that reads it filters by its own
     * Message-ID or recipient.
     */
    public static final class MailpitContainer extends GenericContainer<MailpitContainer> {

        public static final int SMTP_PORT = 1025;
        public static final int HTTP_PORT = 8025;

        MailpitContainer() {
            super(DockerImageName.parse("axllent/mailpit:v1.34.0"));
            withExposedPorts(SMTP_PORT, HTTP_PORT);
        }

        /** The base URL of Mailpit's HTTP API, e.g. {@code http://localhost:32768}. */
        public String apiUrl() {
            return "http://" + getHost() + ":" + getMappedPort(HTTP_PORT);
        }

        @Override
        public void stop() {
            // shared by every context of this JVM; Ryuk stops it
        }
    }

    public static final MailpitContainer MAILPIT = new MailpitContainer();

    @Bean
    MailpitContainer mailpitContainer() {
        return MAILPIT;
    }

    @Bean
    DynamicPropertyRegistrar mailpitProperties(MailpitContainer mailpit) {
        return registry -> {
            registry.add("spring.mail.host", mailpit::getHost);
            registry.add("spring.mail.port", () -> mailpit.getMappedPort(MailpitContainer.SMTP_PORT));
        };
    }

    /**
     * The hotel photo bucket's S3 (story 5.3): MinIO, the same Chainguard build compose pins (the official minio/minio
     * images can no longer be pulled). Like Mailpit, one container per test JVM shared by every context; objects
     * outlive each test class, and keys are random per photo. The bucket is not created here: the ITs that touch S3
     * create it (idempotently) themselves.
     */
    public static final class MinioContainer extends MinIOContainer {

        public static final String BUCKET = "nuzul-photos";

        MinioContainer() {
            super(DockerImageName.parse(
                            "cgr.dev/chainguard/minio@sha256:e4d7e793dd1057d6b5c1157100022f00b3f78ca562aded06e88a6c32f75cb9a6")
                    .asCompatibleSubstituteFor("minio/minio"));
        }

        @Override
        public void stop() {
            // shared by every context of this JVM; Ryuk stops it
        }
    }

    public static final MinioContainer MINIO = new MinioContainer();

    @Bean
    MinioContainer minioContainer() {
        return MINIO;
    }

    /** Points {@code app.s3.*} at MinIO, and photo URLs at its bucket (anonymous GET is not needed by the tests). */
    @Bean
    DynamicPropertyRegistrar minioProperties(MinioContainer minio) {
        return registry -> {
            registry.add("app.s3.endpoint", minio::getS3URL);
            registry.add("app.s3.access-key-id", minio::getUserName);
            registry.add("app.s3.secret-access-key", minio::getPassword);
            registry.add("app.s3.bucket", () -> MinioContainer.BUCKET);
            registry.add("app.photo.cdn-base-url", () -> minio.getS3URL() + "/" + MinioContainer.BUCKET);
        };
    }
}
