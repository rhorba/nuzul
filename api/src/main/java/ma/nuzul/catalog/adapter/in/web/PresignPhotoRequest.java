package ma.nuzul.catalog.adapter.in.web;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * POST /presign body. The allowed types and the size cap are configuration, so the service checks them (400
 * VALIDATION_FAILED either way).
 */
record PresignPhotoRequest(
        @NotBlank @Size(max = 100) String contentType,
        @NotNull @Min(1) Long sizeBytes) {}
