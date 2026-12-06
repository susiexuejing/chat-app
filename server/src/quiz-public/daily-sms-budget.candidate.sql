-- Candidate additive migration, DEV QA database only.
-- The owner must be the dedicated non-runtime schema owner. Do not apply on
-- production or assume this migration activates the account service.
BEGIN;
CREATE TABLE ef_quiz_account_dev.daily_sms_budget (
  beijing_day date PRIMARY KEY,
  reserved smallint NOT NULL CHECK (reserved BETWEEN 1 AND 3)
);
REVOKE ALL ON ef_quiz_account_dev.daily_sms_budget FROM PUBLIC, ef_quiz_account_qa_runtime;
CREATE FUNCTION ef_quiz_account_dev.reserve_daily_sms()
RETURNS boolean
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH slot AS (
    INSERT INTO ef_quiz_account_dev.daily_sms_budget AS ledger(beijing_day, reserved)
    VALUES ((clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date, 1)
    ON CONFLICT (beijing_day) DO UPDATE
       SET reserved = ledger.reserved + 1
     WHERE ledger.reserved < 3
    RETURNING reserved
  )
  SELECT EXISTS (SELECT 1 FROM slot);
$$;
REVOKE ALL ON FUNCTION ef_quiz_account_dev.reserve_daily_sms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ef_quiz_account_dev.reserve_daily_sms() TO ef_quiz_account_qa_runtime;
COMMIT;
