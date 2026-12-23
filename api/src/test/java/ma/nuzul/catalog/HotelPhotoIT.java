package ma.nuzul.catalog;

import static ma.nuzul.support.AdminApi.MINIMAL_HOTEL_JSON;
import static ma.nuzul.support.AdminApi.PROBLEM_JSON;
import static ma.nuzul.support.AdminApi.admin;
import static ma.nuzul.support.AdminApi.createHotel;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.json;
import static ma.nuzul.support.AdminApi.ownerSub;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.TestcontainersConfiguration.MinioContainer;
import ma.nuzul.support.AdminApi;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;

/**
 * Story 5.3: hotel photos end to end against a real MinIO (S3 API) and Postgres: presign, the browser's PUT straight
 * to the bucket (with the signed headers, and refused when the body or type differs), confirm, list, delete, and the
 * photos on the public hotel page.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@Timeout(120)
class HotelPhotoIT {

    private static final HttpClient HTTP =
            HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    S3Client s3;

    @Autowired
    Clock clock;

    @Value("${app.photo.cdn-base-url}")
    String cdnBaseUrl;

    @Value("${app.photo.max-per-hotel}")
    int maxPerHotel;

    private final String owner = ownerSub("photo-owner");
    private final String other = ownerSub("photo-other");
    private String hotel;

    @BeforeEach
    void setUp() throws Exception {
        try {
            s3.createBucket(b -> b.bucket(MinioContainer.BUCKET));
        } catch (BucketAlreadyOwnedByYouException e) {
            // created by an earlier test of this JVM
        }
        hotel = createHotel(mvc, owner, MINIMAL_HOTEL_JSON);
    }

    private String photos(String hotelId) {
        return AdminApi.HOTELS + "/" + hotelId + "/photos";
    }

    private int rows(String hotelId) {
        return jdbc.queryForObject("SELECT count(*) FROM hotel_photo WHERE hotel_id = ?::uuid", Integer.class, hotelId);
    }

    private static String presignBody(String contentType, long size) {
        return "{\"contentType\":\"" + contentType + "\",\"sizeBytes\":" + size + "}";
    }

    private static String confirmBody(String key) {
        return "{\"key\":\"" + key + "\"}";
    }

    /** POSTs /presign as the owner, expects 200 and returns the body. */
    private String presign(String contentType, long size) throws Exception {
        return mvc.perform(json(post(photos(hotel) + "/presign"), presignBody(contentType, size))
                        .with(admin(owner)))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
    }

    /**
     * PUTs {@code body} to the presigned URL as a browser would: every returned header except Content-Length (the JDK
     * client derives it from the body, so a different body sends a different length), optionally with another type.
     */
    private static int put(String presigned, byte[] body, String contentTypeOverride) throws Exception {
        Map<String, String> headers = JsonPath.read(presigned, "$.headers");
        var request = HttpRequest.newBuilder(URI.create(JsonPath.read(presigned, "$.url")))
                .timeout(Duration.ofSeconds(10))
                .PUT(HttpRequest.BodyPublishers.ofByteArray(body));
        headers.forEach((name, value) -> {
            if (!name.equalsIgnoreCase("Content-Length")) {
                request.header(name, name.equalsIgnoreCase("Content-Type") ? contentTypeOverride : value);
            }
        });
        return HTTP.send(request.build(), HttpResponse.BodyHandlers.discarding())
                .statusCode();
    }

    /** Presigns, uploads and confirms a 1000-byte PNG; returns the confirm response body. */
    private String uploadPhoto() throws Exception {
        String presigned = presign("image/png", 1000);
        assertThat(put(presigned, new byte[1000], "image/png")).isEqualTo(200);
        return mvc.perform(json(post(photos(hotel)), confirmBody(JsonPath.read(presigned, "$.key")))
                        .with(admin(owner)))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString();
    }

    private boolean objectExists(String key) {
        try {
            s3.headObject(r -> r.bucket(MinioContainer.BUCKET).key(key));
            return true;
        } catch (NoSuchKeyException e) {
            return false;
        }
    }

    private HeadObjectResponse head(String key) {
        return s3.headObject(r -> r.bucket(MinioContainer.BUCKET).key(key));
    }

    private static String finalOf(String uploadKey) {
        return uploadKey.substring("uploads/".length());
    }

    @Test
    void presignPutConfirmAndListAPhoto() throws Exception {
        String presigned = presign("image/png", 1000);
        String key = JsonPath.read(presigned, "$.key");
        String finalKey = finalOf(key);
        assertThat(key).matches("uploads/hotels/" + hotel + "/[0-9a-f-]{36}\\.png");
        assertThat((String) JsonPath.read(presigned, "$.method")).isEqualTo("PUT");
        assertThat((Map<String, String>) JsonPath.read(presigned, "$.headers"))
                .containsExactlyInAnyOrderEntriesOf(Map.of("Content-Type", "image/png", "Content-Length", "1000"));
        Instant expiresAt = Instant.parse(JsonPath.read(presigned, "$.expiresAt"));
        assertThat(expiresAt)
                .isBetween(Instant.now().plusSeconds(240), Instant.now().plusSeconds(301));
        assertThat(rows(hotel)).as("presign writes nothing").isZero();

        assertThat(put(presigned, new byte[1000], "image/png")).isEqualTo(200);
        String confirmed = mvc.perform(
                        json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", matchesPattern(".*/photos/[0-9a-f-]{36}$")))
                .andExpect(jsonPath("$.url").value(cdnBaseUrl + "/" + finalKey))
                .andExpect(jsonPath("$.contentType").value("image/png"))
                .andExpect(jsonPath("$.sizeBytes").value(1000))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(objectExists(key)).as("the upload is deleted once copied").isFalse();
        assertThat(head(finalKey).contentType()).isEqualTo("image/png");
        assertThat(head(finalKey).contentLength()).isEqualTo(1000);
        assertThat(s3.getObjectTagging(r -> r.bucket(MinioContainer.BUCKET).key(finalKey))
                        .tagSet())
                .isEmpty();
        assertThat(jdbc.queryForObject(
                        "SELECT object_key FROM hotel_photo WHERE hotel_id = ?::uuid", String.class, hotel))
                .isEqualTo(finalKey);
        mvc.perform(get(photos(hotel)).with(admin(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value((String) JsonPath.read(confirmed, "$.id")))
                .andExpect(jsonPath("$[0].url").value(cdnBaseUrl + "/" + finalKey));
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHOTO_ALREADY_CONFIRMED"));
        assertThat(rows(hotel)).isEqualTo(1);
    }

    /* Review finding 2: a presigned PUT stays valid until it expires, so it can be replayed after confirm. */
    @Test
    void replayingThePresignedPutAfterConfirmLeavesTheConfirmedPhotoUntouched() throws Exception {
        String presigned = presign("image/png", 1000);
        String key = JsonPath.read(presigned, "$.key");
        String finalKey = finalOf(key);
        byte[] original = new byte[1000];
        assertThat(put(presigned, original, "image/png")).isEqualTo(200);
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isCreated());
        String etag = head(finalKey).eTag();

        byte[] replayed = new byte[1000];
        Arrays.fill(replayed, (byte) 7);
        assertThat(put(presigned, replayed, "image/png"))
                .as("the replay itself is accepted")
                .isEqualTo(200);

        assertThat(objectExists(key))
                .as("the replay only recreates the throwaway upload")
                .isTrue();
        assertThat(head(finalKey).eTag()).isEqualTo(etag);
        assertThat(head(finalKey).contentLength()).isEqualTo(1000);
        assertThat(s3.getObjectTagging(r -> r.bucket(MinioContainer.BUCKET).key(finalKey))
                        .tagSet())
                .isEmpty();
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHOTO_ALREADY_CONFIRMED"));
        assertThat(head(finalKey).eTag())
                .as("a re-confirm does not copy the replay over it")
                .isEqualTo(etag);
        mvc.perform(get(photos(hotel)).with(admin(owner)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].url").value(cdnBaseUrl + "/" + finalKey));
    }

    /* Review finding 1, end to end: the confirm that took the last slot is not undone by a second confirm of its key. */
    @Test
    void reConfirmingTheKeyThatTookTheLastSlotKeepsItsObject() throws Exception {
        insertPhotoRows(maxPerHotel - 1);
        String presigned = presign("image/png", 1000);
        String key = JsonPath.read(presigned, "$.key");
        assertThat(put(presigned, new byte[1000], "image/png")).isEqualTo(200);
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isCreated());

        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHOTO_ALREADY_CONFIRMED"));
        assertThat(objectExists(finalOf(key))).isTrue();
        assertThat(rows(hotel)).isEqualTo(maxPerHotel);
    }

    private void insertPhotoRows(int count) {
        for (int i = 0; i < count; i++) {
            jdbc.update(
                    "INSERT INTO hotel_photo (id, hotel_id, object_key, content_type, size_bytes)"
                            + " VALUES (?::uuid, ?::uuid, ?, 'image/png', 10)",
                    UUID.randomUUID().toString(),
                    hotel,
                    "hotels/" + hotel + "/" + UUID.randomUUID() + ".png");
        }
    }

    @Test
    void theStoreRefusesAPutWhoseSizeOrTypeDiffersFromTheSignedOne() throws Exception {
        String presigned = presign("image/png", 1000);
        String key = JsonPath.read(presigned, "$.key");

        assertThat(put(presigned, new byte[2000], "image/png"))
                .as("bigger body")
                .isEqualTo(403);
        assertThat(put(presigned, new byte[999], "image/png"))
                .as("smaller body")
                .isEqualTo(403);
        assertThat(put(presigned, new byte[1000], "image/jpeg"))
                .as("other type")
                .isEqualTo(403);
        assertThat(objectExists(key)).isFalse();

        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isUnprocessableContent())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("PHOTO_NOT_UPLOADED"));
        assertThat(rows(hotel)).isZero();
    }

    @Test
    void confirmRefusesAnObjectThatDoesNotMatchItsKey() throws Exception {
        String key = "uploads/hotels/" + hotel + "/" + UUID.randomUUID() + ".png";
        s3.putObject(
                r -> r.bucket(MinioContainer.BUCKET).key(key).contentType("image/gif"),
                RequestBody.fromBytes(new byte[10]));

        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.code").value("PHOTO_UPLOAD_MISMATCH"));
        assertThat(rows(hotel)).isZero();
        assertThat(objectExists(finalOf(key))).isFalse();
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "{\"contentType\":\"image/gif\",\"sizeBytes\":1000}",
                "{\"contentType\":\"image/png\",\"sizeBytes\":0}",
                "{\"contentType\":\"image/png\",\"sizeBytes\":5242881}",
                "{\"contentType\":\"image/png\"}",
                "{\"contentType\":\"\",\"sizeBytes\":1000}"
            })
    void presignRefusesOtherTypesAndSizes(String body) throws Exception {
        mvc.perform(json(post(photos(hotel) + "/presign"), body).with(admin(owner)))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void confirmRefusesKeysOutsideThisHotelAndKeysNeverUploaded() throws Exception {
        String otherHotel = createHotel(mvc, owner, MINIMAL_HOTEL_JSON);
        for (String key : new String[] {
            "uploads/hotels/" + otherHotel + "/" + UUID.randomUUID() + ".png",
            "uploads/hotels/" + hotel + "/../" + otherHotel + "/" + UUID.randomUUID() + ".png",
            "uploads/hotels/" + hotel + "/photo.png",
            "hotels/" + hotel + "/" + UUID.randomUUID() + ".png",
            "elsewhere/" + UUID.randomUUID() + ".png"
        }) {
            mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }
        mvc.perform(json(post(photos(hotel)), confirmBody("uploads/hotels/" + hotel + "/" + UUID.randomUUID() + ".png"))
                        .with(admin(owner)))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.code").value("PHOTO_NOT_UPLOADED"));
        assertThat(rows(hotel)).isZero();
        assertThat(rows(otherHotel)).isZero();
    }

    @Test
    void aForeignHotelIsNotFoundOnEveryEndpointAndNothingIsWritten() throws Exception {
        String photoId = JsonPath.read(uploadPhoto(), "$.id");
        String key = "uploads/hotels/" + hotel + "/" + UUID.randomUUID() + ".png";
        s3.putObject(
                r -> r.bucket(MinioContainer.BUCKET).key(key).contentType("image/png"),
                RequestBody.fromBytes(new byte[10]));

        mvc.perform(json(post(photos(hotel) + "/presign"), presignBody("image/png", 1000))
                        .with(admin(other)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HOTEL_NOT_FOUND"));
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(other)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HOTEL_NOT_FOUND"));
        mvc.perform(get(photos(hotel)).with(admin(other)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HOTEL_NOT_FOUND"));
        mvc.perform(delete(photos(hotel) + "/" + photoId).with(admin(other)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("HOTEL_NOT_FOUND"));

        assertThat(rows(hotel)).isEqualTo(1);
        assertThat(objectExists(key)).as("the upload is untouched").isTrue();
        assertThat(objectExists(finalOf(key))).as("nothing was copied").isFalse();
    }

    @Test
    void guestIs403OnEveryEndpoint() throws Exception {
        mvc.perform(json(post(photos(hotel) + "/presign"), presignBody("image/png", 1))
                        .with(guest()))
                .andExpect(status().isForbidden());
        mvc.perform(json(post(photos(hotel)), confirmBody("k")).with(guest())).andExpect(status().isForbidden());
        mvc.perform(get(photos(hotel)).with(guest())).andExpect(status().isForbidden());
        mvc.perform(delete(photos(hotel) + "/" + UUID.randomUUID()).with(guest()))
                .andExpect(status().isForbidden());
        mvc.perform(get(photos(hotel))).andExpect(status().isUnauthorized());
    }

    @Test
    void atTheCapPresignAndConfirmAreRefused() throws Exception {
        String presigned = presign("image/png", 1000);
        String key = JsonPath.read(presigned, "$.key");
        assertThat(put(presigned, new byte[1000], "image/png")).isEqualTo(200);
        insertPhotoRows(maxPerHotel);

        mvc.perform(json(post(photos(hotel) + "/presign"), presignBody("image/png", 1000))
                        .with(admin(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHOTO_LIMIT_REACHED"))
                .andExpect(jsonPath("$.maxPerHotel").value(maxPerHotel));
        mvc.perform(json(post(photos(hotel)), confirmBody(key)).with(admin(owner)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PHOTO_LIMIT_REACHED"));
        assertThat(rows(hotel)).isEqualTo(maxPerHotel);
        assertThat(objectExists(finalOf(key))).isFalse();
    }

    @Test
    void deleteRemovesTheRowAndTheObject() throws Exception {
        String confirmed = uploadPhoto();
        String photoId = JsonPath.read(confirmed, "$.id");
        String url = JsonPath.read(confirmed, "$.url");
        String key = url.substring(cdnBaseUrl.length() + 1);
        assertThat(objectExists(key)).isTrue();

        mvc.perform(delete(photos(hotel) + "/" + photoId).with(admin(owner))).andExpect(status().isNoContent());

        assertThat(rows(hotel)).isZero();
        assertThat(objectExists(key)).isFalse();
        mvc.perform(get(photos(hotel)).with(admin(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete(photos(hotel) + "/" + photoId).with(admin(owner)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("PHOTO_NOT_FOUND"));
    }

    @Test
    void aPhotoOfAnotherOwnHotelIsNotFoundUnderThisOne() throws Exception {
        String photoId = JsonPath.read(uploadPhoto(), "$.id");
        String otherHotel = createHotel(mvc, owner, MINIMAL_HOTEL_JSON);

        mvc.perform(delete(photos(otherHotel) + "/" + photoId).with(admin(owner)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("PHOTO_NOT_FOUND"));
        assertThat(rows(hotel)).isEqualTo(1);
    }

    @Test
    void thePublicHotelPageListsPhotoUrlsOldestFirst() throws Exception {
        LocalDate checkIn = LocalDate.now(clock).plusDays(25);
        String empty = createHotel(mvc, owner, MINIMAL_HOTEL_JSON);
        String first = JsonPath.read(uploadPhoto(), "$.url");
        String second = JsonPath.read(uploadPhoto(), "$.url");

        mvc.perform(get("/api/v1/hotels/" + hotel)
                        .param("checkIn", checkIn.toString())
                        .param("checkOut", checkIn.plusDays(1).toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hotel.photos", contains(first, second)));
        mvc.perform(get("/api/v1/hotels/" + empty)
                        .param("checkIn", checkIn.toString())
                        .param("checkOut", checkIn.plusDays(1).toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hotel.photos").isEmpty());
    }
}
