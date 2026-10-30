-- Foreign vendors: whether the proposer wants to proceed with signing the vendor agreement
-- ('yes' / 'no'; null when not asked). Additive and idempotent.
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS sign_agreement text;
