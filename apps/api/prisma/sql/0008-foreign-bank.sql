-- Foreign vendors: their bank account cannot be verified, so the account holder name is entered,
-- and the bank is identified by a SWIFT / BIC code instead of an IFSC. Additive and idempotent.
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS swift_code text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS bank_holder_name text;
