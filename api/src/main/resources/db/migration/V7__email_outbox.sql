-- Story 3.4: the guest email queue. The notification consumer inserts one row per reservation event that calls for an
-- email (confirmed, cancelled, expired), in the same transaction as its processed_event claim; the sender drains it
-- later, so a mail outage never blocks reservation-events.
-- No PII here: the sender reads the guest's name and email from reservation (ReservationContacts) when it sends.
--   event_id        the Kafka event-id header: UNIQUE, the second line of dedup behind processed_event
--   next_attempt_at when the sender may try the row next (now on insert, pushed back after a failure)
--   status          PENDING until the sender is done with the row: SENT, SKIPPED (the reservation moved on to another
--                   status, or is gone, so the email would be stale) or FAILED (parked after max-attempts failures)
--   last_error      the exception class name only, never its message (a provider's message can echo the address)
CREATE TABLE email_outbox (
  id              UUID PRIMARY KEY,
  event_id        UUID NOT NULL UNIQUE,
  reservation_id  UUID NOT NULL REFERENCES reservation(id),
  kind            TEXT NOT NULL CHECK (kind IN ('CONFIRMED','CANCELLED','EXPIRED')),
  status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','SKIPPED','FAILED')),
  attempts        INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL,
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at         TIMESTAMPTZ
);
-- The sender's poll: due PENDING rows, oldest first. SENT, SKIPPED and FAILED rows stay out of the index.
CREATE INDEX email_outbox_due ON email_outbox (next_attempt_at) WHERE status = 'PENDING';
