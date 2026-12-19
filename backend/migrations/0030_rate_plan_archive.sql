-- 0028: soft-archive for rate plans (Instinct batch 5).
--
-- Archiving hides a rate plan from the booking page and the working
-- rates list without deleting it: reservations keep their rate_plan_id
-- reference and price snapshot, and the owner can restore the plan from
-- the dashboard. An archived plan is never active, enforced here so no
-- write path can sell an archived plan.

ALTER TABLE rate_plans
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

ALTER TABLE rate_plans
  DROP CONSTRAINT IF EXISTS rate_plans_archived_inactive;
ALTER TABLE rate_plans
  ADD CONSTRAINT rate_plans_archived_inactive CHECK (NOT archived OR NOT active);
