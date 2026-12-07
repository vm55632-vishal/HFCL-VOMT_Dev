-- White-label branding: one brand per installation (row id 'default'), managed by the product admin.
-- Settings are a JSON document validated by the app (packages/shared/src/branding.ts); the images
-- (logo, favicon, sign-in background) are stored here too, so they survive app re-deploys.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0018-platform-branding.sql
CREATE TABLE IF NOT EXISTS platform_branding (
  id                 text           PRIMARY KEY,
  settings           jsonb          NOT NULL DEFAULT '{}'::jsonb,
  logo               bytea,
  logo_type          text,
  favicon            bytea,
  favicon_type       text,
  login_image        bytea,
  login_image_type   text,
  updated_by_id      char(26),
  created_at         timestamptz(6) NOT NULL DEFAULT now(),
  updated_at         timestamptz(6) NOT NULL DEFAULT now()
);
