-- How the proposer completes KYC for a domestic vendor: 'digital' (Digi KYC) or 'manual' (supporting
-- documents uploaded instead). Null means digital (cases raised before the choice existed).
-- Additive and idempotent.
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS kyc_mode text;
