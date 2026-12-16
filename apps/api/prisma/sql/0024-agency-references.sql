-- References given by the agency (Vendor Collection only): one row per reference, in its own
-- table like vendor_references. Case-owned, so the multi-entity scope covers it through the case.
-- Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0024-agency-references.sql --schema prisma/schema.prisma
CREATE TABLE IF NOT EXISTS case_agency_reference (
  id          char(26)    PRIMARY KEY,
  case_id     char(26)    NOT NULL REFERENCES "case"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  position    integer     NOT NULL DEFAULT 0,
  name        text        NOT NULL DEFAULT '',
  occupation  text        NOT NULL DEFAULT '',
  company     text        NOT NULL DEFAULT '',
  phone       text        NOT NULL DEFAULT '',
  feedback    text        NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_agency_reference_case_idx ON case_agency_reference (case_id);

-- An earlier, never-released draft of this change kept the references as a JSON column on
-- case_general; it held no data. Remove it if present.
ALTER TABLE case_general DROP COLUMN IF EXISTS agency_references;
