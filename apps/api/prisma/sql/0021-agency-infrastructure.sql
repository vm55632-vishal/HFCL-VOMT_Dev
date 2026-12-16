-- Infrastructure of the agency (Vendor Collection only): manpower and equipment counts, and
-- whether the agency can invest further in the systems HFCL requires. Null for other categories.
-- Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0021-agency-infrastructure.sql --schema prisma/schema.prisma
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_managers integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_telecallers integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_collectors integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_back_office integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_computers integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_phone_lines integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_fax integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_vehicles integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_can_invest text;
