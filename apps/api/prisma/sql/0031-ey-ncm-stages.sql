-- Collection agency (Vendor Collection) steps after FCU DD: EY DD (EY's due diligence, with the EY
-- report) and NCM Approval. One row per case each, the same shape as the other per-stage tables.
-- Roles `ey` and `ncm` (per company, in user_entity_role; created by scripts/create-ey-ncm.cjs).
-- Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0031-ey-ncm-stages.sql --schema prisma/schema.prisma
CREATE TABLE IF NOT EXISTS case_ey (
  id             char(26)       PRIMARY KEY,
  case_id        char(26)       NOT NULL UNIQUE REFERENCES "case"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  status         text           NOT NULL DEFAULT 'pending',
  decision       text,
  remark         text,
  actioned_by_id char(26),
  entered_at     timestamptz(6),
  completed_at   timestamptz(6),
  data           jsonb          NOT NULL DEFAULT '{}',
  created_at     timestamptz(6) NOT NULL DEFAULT now(),
  updated_at     timestamptz(6) NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS case_ncm (
  id             char(26)       PRIMARY KEY,
  case_id        char(26)       NOT NULL UNIQUE REFERENCES "case"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  status         text           NOT NULL DEFAULT 'pending',
  decision       text,
  remark         text,
  actioned_by_id char(26),
  entered_at     timestamptz(6),
  completed_at   timestamptz(6),
  data           jsonb          NOT NULL DEFAULT '{}',
  created_at     timestamptz(6) NOT NULL DEFAULT now(),
  updated_at     timestamptz(6) NOT NULL DEFAULT now()
);
