-- EF-399 standing DEV only. Apply after path-observation.candidate.sql, before
-- enabling any handler or enrolling any account. This is not part of the DEV app deploy.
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
DO $check$
BEGIN
  IF NOT pg_catalog.has_schema_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev','USAGE')
     OR NOT pg_catalog.has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.session','SELECT')
     OR NOT pg_catalog.has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.session','UPDATE')
  THEN
    RAISE EXCEPTION 'EF-399: existing account session baseline did not match';
  END IF;
  IF EXISTS (SELECT FROM ef_quiz_account_dev.chat_path_fixture_account)
     OR EXISTS (SELECT FROM ef_quiz_account_dev.chat_path_preference)
     OR EXISTS (SELECT FROM ef_quiz_account_dev.chat_path_observation)
     OR EXISTS (SELECT FROM ef_quiz_account_dev.chat_path_continuation)
  THEN
    RAISE EXCEPTION 'EF-399: expected fresh, unenrolled fixture tables';
  END IF;
END
$check$;

GRANT SELECT ON ef_quiz_account_dev.chat_path_fixture_account TO ef_quiz_account_qa_runtime;
-- The existing read-with-lock needs UPDATE; there is no preference write route.
GRANT SELECT, UPDATE ON ef_quiz_account_dev.chat_path_preference TO ef_quiz_account_qa_runtime;
GRANT SELECT, INSERT, UPDATE ON ef_quiz_account_dev.chat_path_observation TO ef_quiz_account_qa_runtime;
GRANT SELECT, INSERT ON ef_quiz_account_dev.chat_path_continuation TO ef_quiz_account_qa_runtime;

DO $verify$
DECLARE
  n text;
  p text;
BEGIN
  FOR n IN SELECT unnest(ARRAY['fixture_account','preference','observation','continuation']) LOOP
    FOR p IN SELECT unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) LOOP
      IF pg_catalog.has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.chat_path_'||n,p)
         IS DISTINCT FROM (p='SELECT' OR (p='INSERT' AND n IN ('observation','continuation'))
                              OR (p='UPDATE' AND n IN ('preference','observation')))
      THEN
        RAISE EXCEPTION 'EF-399: unexpected table privilege % %',n,p;
      END IF;
    END LOOP;
    FOR p IN SELECT unnest(ARRAY['INSERT','UPDATE','REFERENCES']) LOOP
      IF pg_catalog.has_any_column_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.chat_path_'||n,p)
         IS DISTINCT FROM ((p='INSERT' AND n IN ('observation','continuation'))
                              OR (p='UPDATE' AND n IN ('preference','observation')))
      THEN
        RAISE EXCEPTION 'EF-399: unexpected column privilege % %',n,p;
      END IF;
    END LOOP;
  END LOOP;
END
$verify$;
COMMIT;
