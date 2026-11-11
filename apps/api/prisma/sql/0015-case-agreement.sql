-- Vendor agreement execution after Legal approves: a manually signed copy uploaded by the proposer,
-- or an e-sign envelope sent to three signers. SAP confirmation waits until it is signed.
-- Additive and idempotent; apply with: prisma db execute --file prisma/sql/0015-case-agreement.sql

CREATE TABLE IF NOT EXISTS case_agreement (
  id                 char(26)       PRIMARY KEY,
  case_id            char(26)       NOT NULL UNIQUE REFERENCES "case"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  mode               text           NOT NULL,
  status             text           NOT NULL,
  provider_ref       text,
  signers            jsonb          NOT NULL DEFAULT '[]'::jsonb,
  attempts           integer        NOT NULL DEFAULT 0,
  sent_at            timestamptz(6),
  expires_at         timestamptz(6),
  last_reminded_at   timestamptz(6),
  signed_at          timestamptz(6),
  signed_by_id       char(26),
  created_at         timestamptz(6) NOT NULL DEFAULT now(),
  updated_at         timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_agreement_status_idx ON case_agreement (status);
