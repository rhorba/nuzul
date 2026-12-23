package ma.nuzul.catalog.adapter.in.web;

import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import ma.nuzul.catalog.application.ManageHotelPhotosUseCase;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/**
 * Photos of one of the caller's hotels (story 5.3); the owner is always {@code jwt.sub}. The browser uploads the bytes
 * straight to S3: presign, PUT to the returned URL with the returned headers, then confirm the key.
 */
@RestController
@RequestMapping("/api/v1/admin/hotels/{hotelId}/photos")
@PreAuthorize("hasRole('HOTEL_ADMIN')")
class HotelPhotoAdminController {

    private final ManageHotelPhotosUseCase photos;

    HotelPhotoAdminController(ManageHotelPhotosUseCase photos) {
        this.photos = photos;
    }

    /** Signs an upload; nothing is stored until the key is confirmed. */
    @PostMapping("/presign")
    PhotoUploadResponse presign(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID hotelId,
            @Valid @RequestBody PresignPhotoRequest request) {
        return PhotoUploadResponse.from(
                photos.presign(jwt.getSubject(), hotelId, request.contentType(), request.sizeBytes()));
    }

    @PostMapping
    ResponseEntity<PhotoResponse> confirm(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID hotelId,
            @Valid @RequestBody ConfirmPhotoRequest request) {
        var created = PhotoResponse.from(photos.confirm(jwt.getSubject(), hotelId, request.key()));
        URI location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location).body(created);
    }

    /** A plain JSON array, oldest first: bounded by the per-hotel cap, so not paginated. */
    @GetMapping
    List<PhotoResponse> list(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID hotelId) {
        return photos.list(jwt.getSubject(), hotelId).stream()
                .map(PhotoResponse::from)
                .toList();
    }

    @DeleteMapping("/{photoId}")
    ResponseEntity<Void> delete(
            @AuthenticationPrincipal Jwt jwt, @PathVariable UUID hotelId, @PathVariable UUID photoId) {
        photos.delete(jwt.getSubject(), hotelId, photoId);
        return ResponseEntity.noContent().build();
    }
}
