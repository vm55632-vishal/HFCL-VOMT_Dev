-- Ownership of the vendor's registered address: 'owned', 'leased' or 'rented'. Null on older cases.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0016-address-ownership.sql
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS address_ownership text;
