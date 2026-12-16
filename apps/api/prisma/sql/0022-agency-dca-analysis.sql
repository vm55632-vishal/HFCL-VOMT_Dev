-- DCA analysis (Vendor Collection only): what the visit to the debt collection agency found.
-- Free text; null for other categories. Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0022-agency-dca-analysis.sql --schema prisma/schema.prisma
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_dca_person_met text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_dca_staying_since text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_dca_ownership text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_dca_permanent_address text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_dca_org_process text;
