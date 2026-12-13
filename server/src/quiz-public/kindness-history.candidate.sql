-- EF-396: apply only to the existing dedicated DEV account database with its migration role.
-- Stores report categories, not answers, phone number, or session material.
BEGIN;
CREATE TABLE ef_quiz_account_dev.kindness_report (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  submission_id text NOT NULL CHECK (submission_id ~ '^[a-f0-9]{32}$'),
  winners text NOT NULL CHECK (winners IN ('A','B','C','D','AB','AC','AD','BC','BD','CD')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(account_id,submission_id)
);
CREATE INDEX kindness_report_history ON ef_quiz_account_dev.kindness_report(account_id,id DESC);
REVOKE ALL ON ef_quiz_account_dev.kindness_report FROM PUBLIC;
GRANT SELECT, INSERT (account_id,submission_id,winners), UPDATE (submission_id)
  ON ef_quiz_account_dev.kindness_report TO ef_quiz_account_qa_runtime;
GRANT USAGE ON SEQUENCE ef_quiz_account_dev.kindness_report_id_seq TO ef_quiz_account_qa_runtime;
COMMIT;
