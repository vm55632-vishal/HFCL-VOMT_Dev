-- Encrypted copy (envelope, via KeyProvider) of the case's details as last recorded in the audit
-- trail. The next recorded save/submit is compared with it to log each field's old and new value.
-- Null until the first recorded change. Additive and idempotent.
ALTER TABLE "case" ADD COLUMN IF NOT EXISTS trail_snapshot_enc text;
