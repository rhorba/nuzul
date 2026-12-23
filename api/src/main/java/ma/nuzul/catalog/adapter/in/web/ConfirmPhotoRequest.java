package ma.nuzul.catalog.adapter.in.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** POST body: the key presign returned, once the PUT succeeded. */
record ConfirmPhotoRequest(@NotBlank @Size(max = 200) String key) {}
