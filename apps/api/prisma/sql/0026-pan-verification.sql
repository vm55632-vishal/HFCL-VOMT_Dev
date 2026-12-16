-- PAN verification through IDfy (asynchronous): one row per request, holding what was sent, what
-- came back, when, and the outcome. Inputs and responses are personal data, so they are
-- envelope-encrypted; the PAN and the exact inputs are searchable only by blind index.
-- Also keeps the PAN holder's name and date of birth / incorporation entered on the case.
-- Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0026-pan-verification.sql --schema prisma/schema.prisma
CREATE TABLE IF NOT EXISTS pan_verification (
  id                  char(26)       PRIMARY KEY,
  entity_id           char(26)       NOT NULL,
  requested_by_id     char(26)       NOT NULL,
  provider            text           NOT NULL DEFAULT 'idfy',
  pan_blind_index     text           NOT NULL,
  input_blind_index   text           NOT NULL,
  input_enc           text           NOT NULL,
  task_id             text           NOT NULL,
  provider_request_id text,
  status              text           NOT NULL DEFAULT 'in_progress',
  pan_valid           boolean,
  name_match          boolean,
  dob_match           boolean,
  message             text,
  result_enc          text,
  response_enc        text,
  requested_at        timestamptz(6) NOT NULL DEFAULT now(),
  completed_at        timestamptz(6)
);
CREATE INDEX IF NOT EXISTS pan_verification_input_idx
  ON pan_verification (entity_id, input_blind_index, status);
-- The database itself refuses a second request for a PAN while one by the same user is running.
CREATE UNIQUE INDEX IF NOT EXISTS pan_verification_in_progress_key
  ON pan_verification (entity_id, requested_by_id, pan_blind_index)
  WHERE status = 'in_progress';

ALTER TABLE case_general ADD COLUMN IF NOT EXISTS pan_holder_name text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS pan_dob_enc text;
