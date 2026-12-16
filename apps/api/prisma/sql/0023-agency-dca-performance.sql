-- Product-wise DCA performance and deficiency indicators (Vendor Collection only): efficiency,
-- settlement and turnover rates (whole-number percentages) per bucket 1-2, 3-6, 6-12 and 12+.
-- Null for other categories. Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0023-agency-dca-performance.sql --schema prisma/schema.prisma
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_efficiency_1to2 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_efficiency_3to6 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_efficiency_6to12 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_efficiency_12plus integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_settlement_1to2 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_settlement_3to6 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_settlement_6to12 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_settlement_12plus integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_turnover_1to2 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_turnover_3to6 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_turnover_6to12 integer;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_perf_turnover_12plus integer;
