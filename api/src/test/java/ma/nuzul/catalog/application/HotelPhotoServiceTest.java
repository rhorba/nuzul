package ma.nuzul.catalog.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.application.HotelPhotoRepositoryPort.InsertOutcome;
import ma.nuzul.catalog.application.PhotoStoragePort.PresignedUpload;
import ma.nuzul.catalog.application.PhotoStoragePort.StoredObject;
import ma.nuzul.catalog.domain.HotelPhoto;
import ma.nuzul.catalog.domain.PhotoType;
import ma.nuzul.shared.error.CodedException;
import ma.nuzul.shared.error.ConflictException;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import ma.nuzul.shared.error.UnprocessableException;
import ma.nuzul.shared.outbox.RecordingOutbox;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Photo use-case rules (story 5.3) against in-memory repositories and a mocked object store; no Spring. */
class HotelPhotoServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-20T09:00:00.123456789Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    private static final long MAX_BYTES = 5_000;
    private static final int MAX_PER_HOTEL = 2;
    private static final Duration TTL = Duration.ofMinutes(5);
    private static final PhotoProperties PROPERTIES =
            new PhotoProperties(TTL, MAX_BYTES, MAX_PER_HOTEL, "http://cdn.test/photos/");

    private final InMemoryHotelRepository hotelRepo = new InMemoryHotelRepository();
    private final InMemoryHotelPhotoRepository photoRepo = new InMemoryHotelPhotoRepository();
    private final PhotoStoragePort storage = mock(PhotoStoragePort.class);
    private final HotelAdminService hotelService = new HotelAdminService(hotelRepo, new RecordingOutbox(), CLOCK);
    private final HotelPhotoService service = new HotelPhotoService(hotelRepo, photoRepo, storage, PROPERTIES, CLOCK);

    private final UUID hotel = hotelOf("owner-a");

    private UUID hotelOf(String owner) {
        return hotelService
                .create(owner, new HotelDetails("Riad", "Fes", null, null, List.of(), null, null))
                .id();
    }

    /** An upload key, as presign generates them. */
    private String keyOf(UUID hotelId, String extension) {
        return "uploads/hotels/" + hotelId + "/" + UUID.randomUUID() + "." + extension;
    }

    /** The final key an upload key's confirmed copy goes to. */
    private static String finalOf(String uploadKey) {
        return uploadKey.substring("uploads/".length());
    }

    private void stored(String key, String contentType, long size) {
        when(storage.head(key)).thenReturn(Optional.of(new StoredObject(contentType, size)));
        when(storage.copy(key, finalOf(key))).thenReturn(true);
    }

    private HotelPhoto existingPhoto(UUID hotelId, Instant createdAt) {
        var p = new HotelPhoto(
                UUID.randomUUID(), hotelId, finalOf(keyOf(hotelId, "png")), PhotoType.PNG, 10, createdAt);
        photoRepo.rows.put(p.id(), p);
        return p;
    }

    private static String codeOf(Throwable e) {
        return ((CodedException) e).code();
    }

    @Test
    void presignSignsAServerGeneratedKeyWithTypeSizeAndTtlAndWritesNothing() {
        Instant expires = NOW.plus(TTL);
        when(storage.presignPut(anyString(), eq("image/png"), eq(1000L), eq(TTL)))
                .thenAnswer(i -> new PresignedUpload(
                        "http://s3.test/" + i.getArgument(0), Map.of("Content-Type", "image/png"), expires));

        PhotoUpload upload = service.presign("owner-a", hotel, "image/png", 1000);

        assertThat(upload.key()).matches("uploads/hotels/" + hotel + "/[0-9a-f-]{36}\\.png");
        assertThat(upload.url()).isEqualTo("http://s3.test/" + upload.key());
        assertThat(upload.method()).isEqualTo("PUT");
        assertThat(upload.headers()).containsEntry("Content-Type", "image/png");
        assertThat(upload.expiresAt()).isEqualTo(expires);
        assertThat(photoRepo.rows).isEmpty();
    }

    @Test
    void presignGivesEachTypeItsExtensionAndAFreshKey() {
        when(storage.presignPut(anyString(), anyString(), anyLong(), any()))
                .thenAnswer(i -> new PresignedUpload("u", Map.of(), NOW));

        assertThat(service.presign("owner-a", hotel, "image/jpeg", 1).key()).endsWith(".jpg");
        assertThat(service.presign("owner-a", hotel, "image/webp", 1).key()).endsWith(".webp");
        assertThat(service.presign("owner-a", hotel, "image/png", MAX_BYTES).key())
                .isNotEqualTo(service.presign("owner-a", hotel, "image/png", MAX_BYTES)
                        .key());
    }

    @ParameterizedTest
    @ValueSource(strings = {"image/gif", "image/PNG", "image/png; charset=x", "", "text/html"})
    void presignRefusesOtherContentTypes(String contentType) {
        assertThatThrownBy(() -> service.presign("owner-a", hotel, contentType, 1000))
                .isInstanceOf(DomainValidationException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("VALIDATION_FAILED");
        verifyNoInteractions(storage);
    }

    @Test
    void presignRefusesNullContentType() {
        assertThatThrownBy(() -> service.presign("owner-a", hotel, null, 1000))
                .isInstanceOf(DomainValidationException.class);
    }

    @ParameterizedTest
    @ValueSource(longs = {0, -1, MAX_BYTES + 1})
    void presignRefusesSizesOutsideOneToMax(long size) {
        assertThatThrownBy(() -> service.presign("owner-a", hotel, "image/png", size))
                .isInstanceOf(DomainValidationException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("VALIDATION_FAILED");
        verifyNoInteractions(storage);
    }

    @Test
    void everyOperationOnAForeignOrUnknownHotelIsHotelNotFoundAndTouchesNothing() {
        HotelPhoto photo = existingPhoto(hotel, NOW);
        String key = keyOf(hotel, "png");

        for (UUID h : List.of(hotel, UUID.randomUUID())) {
            assertThatThrownBy(() -> service.presign("owner-b", h, "image/png", 1000))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("HOTEL_NOT_FOUND");
            assertThatThrownBy(() -> service.confirm("owner-b", h, key))
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("HOTEL_NOT_FOUND");
            assertThatThrownBy(() -> service.list("owner-b", h))
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("HOTEL_NOT_FOUND");
            assertThatThrownBy(() -> service.delete("owner-b", h, photo.id()))
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("HOTEL_NOT_FOUND");
        }
        verifyNoInteractions(storage);
        assertThat(photoRepo.rows).containsOnlyKeys(photo.id());
    }

    @Test
    void presignAtTheCapIsPhotoLimitReached() {
        existingPhoto(hotel, NOW);
        existingPhoto(hotel, NOW);

        assertThatThrownBy(() -> service.presign("owner-a", hotel, "image/png", 1000))
                .isInstanceOf(ConflictException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_LIMIT_REACHED");
        verifyNoInteractions(storage);
    }

    @Test
    void confirmChecksTheUploadCopiesItToTheFinalKeyRecordsItThenDeletesTheUpload() {
        String key = keyOf(hotel, "png");
        String finalKey = finalOf(key);
        stored(key, "image/png", 1000);

        PhotoView view = service.confirm("owner-a", hotel, key);

        assertThat(view.url()).isEqualTo("http://cdn.test/photos/" + finalKey);
        assertThat(view.contentType()).isEqualTo("image/png");
        assertThat(view.sizeBytes()).isEqualTo(1000);
        assertThat(view.createdAt()).isEqualTo(Instant.parse("2026-12-20T09:00:00.123456Z"));
        assertThat(photoRepo.rows.get(view.id()))
                .extracting(HotelPhoto::hotelId, HotelPhoto::objectKey, HotelPhoto::type)
                .containsExactly(hotel, finalKey, PhotoType.PNG);
        var inOrder = inOrder(storage);
        inOrder.verify(storage).head(key);
        inOrder.verify(storage).copy(key, finalKey);
        inOrder.verify(storage).delete(key);
        verify(storage, never()).delete(finalKey);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "other-hotel",
                "final-key",
                "uploads/hotels/%s/not-a-uuid.png",
                "uploads/hotels/%s/00000000-0000-0000-0000-000000000000.gif",
                "uploads/hotels/%s/../00000000-0000-0000-0000-000000000000.png",
                "uploads/uploads/hotels/%s/00000000-0000-0000-0000-000000000000.png",
                "hotels/%s/not-a-uuid.png",
                "hotels/%s/00000000-0000-0000-0000-000000000000.gif",
                "hotels/%s/../00000000-0000-0000-0000-000000000000.png",
                "hotels/%s/00000000-0000-0000-0000-000000000000.png/x",
                "/hotels/%s/00000000-0000-0000-0000-000000000000.png",
                "hotels/%s/00000000-0000-0000-0000-00000000000A.png",
                ""
            })
    void confirmRefusesKeysThatAreNotThisHotelsGeneratedShape(String template) {
        String key = switch (template) {
            case "other-hotel" -> keyOf(UUID.randomUUID(), "png");
            case "final-key" -> finalOf(keyOf(hotel, "png"));
            default -> template.formatted(hotel);
        };

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .isInstanceOf(DomainValidationException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("VALIDATION_FAILED");
        verifyNoInteractions(storage);
        assertThat(photoRepo.rows).isEmpty();
    }

    @Test
    void confirmRefusesNullKey() {
        assertThatThrownBy(() -> service.confirm("owner-a", hotel, null)).isInstanceOf(DomainValidationException.class);
    }

    @Test
    void confirmOfAKeyNeverUploadedIsPhotoNotUploaded() {
        String key = keyOf(hotel, "png");
        when(storage.head(key)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .isInstanceOf(UnprocessableException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_NOT_UPLOADED");
        verify(storage, never()).copy(any(), any());
        assertThat(photoRepo.rows).isEmpty();
    }

    @Test
    void confirmRefusesAnObjectWhoseTypeOrSizeDoesNotMatch() {
        String jpegAsPng = keyOf(hotel, "png");
        stored(jpegAsPng, "image/jpeg", 1000);
        String noType = keyOf(hotel, "png");
        stored(noType, null, 1000);
        String tooBig = keyOf(hotel, "webp");
        stored(tooBig, "image/webp", MAX_BYTES + 1);
        String empty = keyOf(hotel, "jpg");
        stored(empty, "image/jpeg", 0);

        for (String key : List.of(jpegAsPng, noType, tooBig, empty)) {
            assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                    .isInstanceOf(UnprocessableException.class)
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("PHOTO_UPLOAD_MISMATCH");
        }
        verify(storage, never()).copy(any(), any());
        assertThat(photoRepo.rows).isEmpty();
    }

    @Test
    void confirmingTheSameKeyTwiceIsAlreadyConfirmedBeforeAnyStoreCall() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        service.confirm("owner-a", hotel, key);
        clearInvocations(storage);

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .isInstanceOf(ConflictException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_ALREADY_CONFIRMED");
        assertThat(photoRepo.rows).hasSize(1);
        verifyNoInteractions(storage);
    }

    @Test
    void confirmLosingARaceForTheSameKeyIsAlreadyConfirmedAndNeverDeletesTheFinalObject() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        photoRepo.nextOutcome = InsertOutcome.DUPLICATE_KEY;

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_ALREADY_CONFIRMED");
        verify(storage, never()).delete(any());
    }

    /* Finding 1: the real ordering, through the fake that mirrors the JDBC one (duplicate checked before the cap). */
    @Test
    void aSecondConfirmOfTheKeyThatTookTheLastSlotIsAlreadyConfirmedNotLimitReached() {
        existingPhoto(hotel, NOW);
        String key = keyOf(hotel, "png");
        String finalKey = finalOf(key);
        var winner = new HotelPhoto(UUID.randomUUID(), hotel, finalKey, PhotoType.PNG, 1000, NOW);

        assertThat(photoRepo.insertWithinCap(winner, MAX_PER_HOTEL)).isEqualTo(InsertOutcome.INSERTED);
        var loser = new HotelPhoto(UUID.randomUUID(), hotel, finalKey, PhotoType.PNG, 1000, NOW);
        assertThat(photoRepo.insertWithinCap(loser, MAX_PER_HOTEL)).isEqualTo(InsertOutcome.DUPLICATE_KEY);
    }

    @Test
    void confirmWhoseInsertFailsDeletesTheFinalCopyAndRethrows() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        var outage = new IllegalStateException("database down");
        photoRepo.nextFailure = outage;

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key)).isSameAs(outage);
        verify(storage).copy(key, finalOf(key));
        verify(storage).delete(finalOf(key));
        verify(storage, never()).delete(key);
    }

    /* The upload vanished between HEAD and copy: a concurrent confirm of the same key won and deleted it. */
    @Test
    void confirmWhoseUploadVanishesBeforeTheCopyIsAlreadyConfirmedWhenTheWinnersRowExists() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        when(storage.copy(key, finalOf(key))).thenAnswer(i -> {
            var winner = new HotelPhoto(UUID.randomUUID(), hotel, finalOf(key), PhotoType.PNG, 1000, NOW);
            photoRepo.rows.put(winner.id(), winner);
            return false;
        });

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_ALREADY_CONFIRMED");
        verify(storage, never()).delete(any());
        assertThat(photoRepo.rows).hasSize(1);
    }

    @Test
    void confirmWhoseUploadVanishesBeforeTheCopyWithNoRowIsPhotoNotUploaded() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        when(storage.copy(key, finalOf(key))).thenReturn(false);

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_NOT_UPLOADED");
        verify(storage, never()).delete(any());
        assertThat(photoRepo.rows).isEmpty();
    }

    /* The insert threw but the row exists (COMMIT succeeded, its acknowledgement was lost): the copy is a live photo. */
    @Test
    void confirmWhoseInsertFailsKeepsTheFinalCopyWhenItsRowExistsAnyway() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        var lostAck = new IllegalStateException("connection reset during COMMIT");
        photoRepo.nextFailure = lostAck;
        photoRepo.insertBeforeFailing = true;

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key)).isSameAs(lostAck);
        verify(storage, never()).delete(any());
        assertThat(photoRepo.rows).hasSize(1);
    }

    @Test
    void confirmWhoseInsertFailsKeepsTheFinalCopyWhenTheRowCannotBeChecked() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        var outage = new IllegalStateException("database down");
        photoRepo.nextFailure = outage;
        photoRepo.existsFailureAfterInsertFailure = new IllegalStateException("still down");

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key)).isSameAs(outage);
        verify(storage, never()).delete(any());
    }

    @Test
    void confirmWhoseInsertFailsStillRethrowsWhenTheCopyCannotBeDeleted() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        var outage = new IllegalStateException("database down");
        photoRepo.nextFailure = outage;
        doThrow(new IllegalStateException("S3 down")).when(storage).delete(finalOf(key));

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key)).isSameAs(outage);
    }

    @Test
    void confirmSucceedsWhenTheUploadCannotBeDeleted() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        doThrow(new IllegalStateException("S3 down")).when(storage).delete(key);

        PhotoView view = service.confirm("owner-a", hotel, key);

        assertThat(photoRepo.rows).containsKey(view.id());
    }

    @Test
    void confirmAtTheCapIsPhotoLimitReachedBeforeAnyStoreCall() {
        existingPhoto(hotel, NOW);
        existingPhoto(hotel, NOW);

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, keyOf(hotel, "png")))
                .isInstanceOf(ConflictException.class)
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_LIMIT_REACHED");
        verifyNoInteractions(storage);
    }

    @Test
    void confirmLosingTheLastSlotToARaceDeletesTheFinalCopyAndLeavesTheUpload() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        photoRepo.nextOutcome = InsertOutcome.CAP_REACHED;

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_LIMIT_REACHED");
        verify(storage).delete(finalOf(key));
        verify(storage, never()).delete(key);
    }

    @Test
    void confirmLosingTheLastSlotStillAnswersLimitReachedWhenTheDeleteFails() {
        String key = keyOf(hotel, "png");
        stored(key, "image/png", 1000);
        photoRepo.nextOutcome = InsertOutcome.CAP_REACHED;
        doThrow(new IllegalStateException("S3 down")).when(storage).delete(finalOf(key));

        assertThatThrownBy(() -> service.confirm("owner-a", hotel, key))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_LIMIT_REACHED");
    }

    @Test
    void listReturnsOnlyThisHotelsPhotosOldestFirstWithUrls() {
        HotelPhoto newer = existingPhoto(hotel, NOW);
        HotelPhoto older = existingPhoto(hotel, NOW.minusSeconds(60));
        existingPhoto(hotelOf("owner-a"), NOW);

        assertThat(service.list("owner-a", hotel))
                .extracting(PhotoView::id, PhotoView::url)
                .containsExactly(
                        tuple(older.id(), "http://cdn.test/photos/" + older.objectKey()),
                        tuple(newer.id(), "http://cdn.test/photos/" + newer.objectKey()));
    }

    @Test
    void deleteRemovesTheRowThenTheObject() {
        HotelPhoto photo = existingPhoto(hotel, NOW);

        service.delete("owner-a", hotel, photo.id());

        assertThat(photoRepo.rows).isEmpty();
        verify(storage).delete(photo.objectKey());
    }

    @Test
    void deleteStillSucceedsWhenTheObjectCannotBeDeleted() {
        HotelPhoto photo = existingPhoto(hotel, NOW);
        doThrow(new IllegalStateException("S3 down")).when(storage).delete(photo.objectKey());

        service.delete("owner-a", hotel, photo.id());

        assertThat(photoRepo.rows).isEmpty();
    }

    @Test
    void deleteOfAPhotoOfAnotherHotelOrUnknownIsPhotoNotFound() {
        UUID otherHotel = hotelOf("owner-a");
        HotelPhoto elsewhere = existingPhoto(otherHotel, NOW);

        for (UUID id : List.of(elsewhere.id(), UUID.randomUUID())) {
            assertThatThrownBy(() -> service.delete("owner-a", hotel, id))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(HotelPhotoServiceTest::codeOf)
                    .isEqualTo("PHOTO_NOT_FOUND");
        }
        assertThat(photoRepo.rows).containsOnlyKeys(elsewhere.id());
        verifyNoInteractions(storage);
    }

    @Test
    void deleteRacedByAnotherDeleteIsPhotoNotFound() {
        HotelPhoto photo = existingPhoto(hotel, NOW);
        HotelPhotoRepositoryPort racing = mock(HotelPhotoRepositoryPort.class);
        when(racing.findByIdAndHotel(photo.id(), hotel)).thenReturn(Optional.of(photo));
        when(racing.delete(photo.id(), hotel)).thenReturn(false);
        var racedService = new HotelPhotoService(hotelRepo, racing, storage, PROPERTIES, CLOCK);

        assertThatThrownBy(() -> racedService.delete("owner-a", hotel, photo.id()))
                .extracting(HotelPhotoServiceTest::codeOf)
                .isEqualTo("PHOTO_NOT_FOUND");
        verifyNoInteractions(storage);
    }

    @Test
    void propertiesDropTrailingSlashesFromTheCdnBaseUrl() {
        assertThat(new PhotoProperties(TTL, 1, 1, "http://cdn.test//").urlOf("hotels/k.png"))
                .isEqualTo("http://cdn.test/hotels/k.png");
        assertThat(new PhotoProperties(TTL, 1, 1, null).cdnBaseUrl()).isNull();
    }
}
