-- FCU vendor agencies. FCU can hand a case's address checks to an outside field-verification
-- agency (per company), whose users see only the cases handed to their agency. The FCU review also
-- records the process owner, the initiation / hand-off dates and who conducted the checks.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0013-fcu-agency.sql

CREATE TABLE IF NOT EXISTS fcu_agency (
  id            char(26)       PRIMARY KEY,
  entity_id     char(26)       NOT NULL REFERENCES entity(id) ON UPDATE CASCADE,
  name          text           NOT NULL,
  contact_email text,
  active        boolean        NOT NULL DEFAULT true,
  created_at    timestamptz(6) NOT NULL DEFAULT now(),
  updated_at    timestamptz(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fcu_agency_entity_name_key ON fcu_agency (entity_id, lower(name));

-- The agency a user works for (users holding the fcu_vendor role).
ALTER TABLE users ADD COLUMN IF NOT EXISTS fcu_agency_id char(26) REFERENCES fcu_agency(id) ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS process_owner_id      char(26);
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS initiated_on          date;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS conducted_by          text;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS agency_id             char(26) REFERENCES fcu_agency(id) ON UPDATE CASCADE;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS handoff_on            date;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS agency_status         text;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS residential_check     boolean;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS office_check          boolean;
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS agency_submitted_at   timestamptz(6);
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS agency_submitted_by_id char(26);
CREATE INDEX IF NOT EXISTS case_fcu_agency_idx ON case_fcu (agency_id);
