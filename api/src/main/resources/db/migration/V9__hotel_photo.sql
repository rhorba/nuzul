-- Story 5.3: hotel photos. The bytes live in S3 (MinIO locally); this table only records confirmed uploads.
-- The browser PUTs to a presigned URL (5 minutes, signed Content-Type + Content-Length, tagged pending=true), then the
-- admin confirms: the API HEADs the object, checks it against the signed type and size, removes the pending tag and
-- inserts the row. An upload that is never confirmed keeps its tag and the bucket lifecycle expires it after a day.
--   object_key    hotels/{hotel_id}/{uuid}.{jpg|png|webp}, server-generated: UNIQUE so a key is confirmed only once
--   size_bytes    as S3 reported it on confirm (at most the configured cap, 5 MB by default)
-- Hotels are never hard-deleted (status), so the FK has no cascade, like room_type.
CREATE TABLE hotel_photo (
  id           UUID PRIMARY KEY,
  hotel_id     UUID NOT NULL REFERENCES hotel(id),
  object_key   TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes   BIGINT NOT NULL CHECK (size_bytes > 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Listing a hotel's photos (admin panel and public hotel page), oldest first; also counts them for the per-hotel cap.
CREATE INDEX hotel_photo_hotel ON hotel_photo (hotel_id, created_at);
