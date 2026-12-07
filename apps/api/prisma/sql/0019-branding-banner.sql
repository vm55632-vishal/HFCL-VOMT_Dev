-- Branding: an uploadable dashboard banner image (e.g. the client's head-office photo).
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0019-branding-banner.sql
ALTER TABLE platform_branding ADD COLUMN IF NOT EXISTS banner_image bytea;
ALTER TABLE platform_branding ADD COLUMN IF NOT EXISTS banner_image_type text;
