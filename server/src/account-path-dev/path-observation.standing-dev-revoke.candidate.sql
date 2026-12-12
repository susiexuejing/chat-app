-- EF-399 standing DEV only. First disable the new route and restore the
-- previous listener artifact. Preserve records for inspection; revoke only new grants.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'ef_quiz_qa_dev' OR pg_catalog.inet_server_addr() IS NOT NULL
     OR current_user = 'ef_quiz_account_qa_runtime'
     OR NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname='ef_quiz_account_qa_runtime' AND NOT rolsuper)
  THEN
    RAISE EXCEPTION 'EF-399: wrong DB, connection, or role';
  END IF;
END
$guard$;
REVOKE SELECT ON ef_quiz_account_dev.chat_path_fixture_account FROM ef_quiz_account_qa_runtime;
REVOKE SELECT, UPDATE ON ef_quiz_account_dev.chat_path_preference FROM ef_quiz_account_qa_runtime;
REVOKE SELECT, INSERT, UPDATE ON ef_quiz_account_dev.chat_path_observation FROM ef_quiz_account_qa_runtime;
REVOKE SELECT, INSERT ON ef_quiz_account_dev.chat_path_continuation FROM ef_quiz_account_qa_runtime;
COMMIT;
