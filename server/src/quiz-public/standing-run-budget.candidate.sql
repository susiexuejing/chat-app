-- Dedicated DEV only. Existing short plans keep their original constraints.
-- The owner, not the runtime role, enrolls exactly the approved recipient.
BEGIN;
ALTER TABLE ef_quiz_account_dev.run_budget
  DROP CONSTRAINT run_budget_check,
  DROP CONSTRAINT run_budget_max_calls_check,
  ADD CONSTRAINT run_budget_scope_check CHECK (
    (run_id ~ '^standing-dev-[0-9]{8}$' AND max_calls = 3
      AND MOD(starts_ms + 28800000, 86400000) = 0
      AND ends_ms = starts_ms + 86400000)
    OR
    (run_id !~ '^standing-dev-' AND max_calls BETWEEN 1 AND 2
      AND ends_ms > starts_ms AND ends_ms - starts_ms <= 900000)
  );
CREATE UNIQUE INDEX run_budget_standing_scope_once
  ON ef_quiz_account_dev.run_budget (run_id, operation)
  WHERE run_id ~ '^standing-dev-[0-9]{8}$';
COMMIT;
