-- Date of incorporation / commencement of business of the vendor. Null on older cases.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0017-incorporation-date.sql
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS incorporation_date date;
