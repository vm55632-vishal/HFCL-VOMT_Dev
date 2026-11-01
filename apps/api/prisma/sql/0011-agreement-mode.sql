-- How the vendor agreement is executed: 'digital' (signed digitally) or 'manual' (a signed copy is
-- uploaded). Null when not asked. Additive and idempotent.
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agreement_mode text;
