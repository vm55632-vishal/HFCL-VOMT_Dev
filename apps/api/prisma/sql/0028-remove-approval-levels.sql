-- Remove the L1 -> L2 -> L3 approval levels (added by 0004). DESTRUCTIVE: drops the three level
-- tables and the approval_levels columns, and removes the l1/l2/l3 roles from every user.
-- Run it only once every deployed API is on a build without the levels: an older build still reads
-- these columns and would fail. It stops, changing nothing, if any case has ever used a level.
-- Idempotent; apply with: prisma db execute --file prisma/sql/0028-remove-approval-levels.sql

DO $$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['case_l1', 'case_l2', 'case_l3'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM %I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION '% still holds % decision(s); nothing was removed', t, n;
      END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM "case" WHERE stage IN ('l1', 'l2', 'l3')) THEN
    RAISE EXCEPTION 'a case is still waiting at an approval level; nothing was removed';
  END IF;

  DROP TABLE IF EXISTS case_l1, case_l2, case_l3;
  ALTER TABLE vendor_category DROP COLUMN IF EXISTS approval_levels;
  ALTER TABLE "case"          DROP COLUMN IF EXISTS approval_levels;

  -- The demo approvers (kept as records for the audit log) can no longer sign in.
  UPDATE users SET status = 'DEACTIVATED'
   WHERE email IN ('l1@vop.local', 'l2@vop.local', 'l3@vop.local');
  DELETE FROM user_entity_role WHERE role_key IN ('l1', 'l2', 'l3');
  DELETE FROM "_UserRoles" WHERE "A" IN (SELECT id FROM roles WHERE key IN ('l1', 'l2', 'l3'));
  DELETE FROM roles WHERE key IN ('l1', 'l2', 'l3');
END $$;
