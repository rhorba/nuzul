-- Story 6.3: the W3C traceparent of the request that appended the event, so the relay's Kafka publish (and the
-- consumers behind it) continue that request's trace instead of starting a new one. Nullable, no default, no
-- backfill: a metadata-only change, safe on a live table; rows appended without tracing simply stay NULL.
ALTER TABLE outbox_event ADD COLUMN trace_parent TEXT;
