-- Evaluation Card: the review a collection agency (Vendor Collection) case goes through first,
-- before the parallel reviews. One row per case, the same shape as the other per-stage tables.
-- The approver role is `evaluation` (per company, in user_entity_role; created by
-- scripts/create-evaluator.cjs). Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0025-evaluation-card.sql --schema prisma/schema.prisma
CREATE TABLE IF NOT EXISTS case_evaluation (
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
