-- FCU vendors work per state: each agency covers one Indian state, and FCU picks the agency for the
-- vendor's state. The case's FCU review records the state it was handed off for.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0014-fcu-agency-state.sql

ALTER TABLE fcu_agency ADD COLUMN IF NOT EXISTS state text;
CREATE INDEX IF NOT EXISTS fcu_agency_state_idx ON fcu_agency (entity_id, state);
ALTER TABLE case_fcu ADD COLUMN IF NOT EXISTS vendor_state text;
