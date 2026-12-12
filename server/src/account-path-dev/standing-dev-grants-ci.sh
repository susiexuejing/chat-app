#!/usr/bin/env bash
# Only the disposable PostgreSQL job service. Never use host psql or inherited PG*.
set -euo pipefail
: "${EF399_CI_PG_ID:?Missing the workflow-owned service container ID}"
[[ $EF399_CI_PG_ID =~ ^[0-9a-f]{64}$ ]]
base="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)"
query() { docker exec -i "$EF399_CI_PG_ID" psql -X -U ef399_fixture -h /var/run/postgresql -v ON_ERROR_STOP=1 -d "$1" "${@:2}"; }
scope='ef_quiz_qa_dev'
[[ $(query ef399_fixture -Atc 'SELECT current_database(), inet_server_addr() IS NULL') = 'ef399_fixture|t' ]]
grants="$base/path-observation.standing-dev-grants.candidate.sql"
revoke="$base/path-observation.standing-dev-revoke.candidate.sql"
# Wrong DB fails at the guard, independent of schema and privileges.
if msg=$(query ef399_fixture <"$grants" 2>&1); then exit 1; fi
grep -Fq 'EF-399: wrong DB, connection, or role' <<<"$msg"
query ef399_fixture <<'SQL'
CREATE DATABASE ef_quiz_qa_dev;
CREATE ROLE ef_quiz_account_qa_runtime NOLOGIN;
SQL
query "$scope" <<'SQL'
CREATE SCHEMA ef_quiz_account_dev;
CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY);
CREATE TABLE ef_quiz_account_dev.session(account_id uuid PRIMARY KEY);
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_quiz_account_qa_runtime;
GRANT SELECT, UPDATE ON ef_quiz_account_dev.session TO ef_quiz_account_qa_runtime;
SQL
query "$scope" <"$base/path-observation.candidate.sql"
# Reject extra inherited permissions and leave no partial grant on failure.
query "$scope" -c 'GRANT DELETE ON ef_quiz_account_dev.chat_path_observation TO ef_quiz_account_qa_runtime'
if msg=$(query "$scope" <"$grants" 2>&1); then exit 1; fi
grep -Fq 'EF-399: unexpected table privilege observation DELETE' <<<"$msg"
[[ $(query "$scope" -Atc "SELECT has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.chat_path_fixture_account','SELECT')") = f ]]
query "$scope" -c 'REVOKE DELETE ON ef_quiz_account_dev.chat_path_observation FROM ef_quiz_account_qa_runtime'
query "$scope" <"$grants"
query "$scope" <<'SQL'
BEGIN;
SET LOCAL ROLE ef_quiz_account_qa_runtime;
SELECT 1 FROM ef_quiz_account_dev.chat_path_fixture_account;
SELECT 1 FROM ef_quiz_account_dev.chat_path_preference FOR UPDATE;
SELECT 1 FROM ef_quiz_account_dev.session FOR UPDATE;
DO $test$
BEGIN
  BEGIN
    INSERT INTO ef_quiz_account_dev.chat_path_fixture_account VALUES
      ('9ffd16ec-a181-4d0d-a377-03f429c51059',now()+interval '1 minute');
    RAISE EXCEPTION 'unexpected fixture enrollment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM ef_quiz_account_dev.chat_path_observation;
    RAISE EXCEPTION 'unexpected delete';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$test$;
COMMIT;
INSERT INTO ef_quiz_account_dev.account VALUES ('9ffd16ec-a181-4d0d-a377-03f429c51059');
INSERT INTO ef_quiz_account_dev.chat_path_fixture_account VALUES
  ('9ffd16ec-a181-4d0d-a377-03f429c51059',now()+interval '1 minute');
SQL
query "$scope" <"$revoke"
[[ $(query "$scope" -Atc "
 SELECT has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.session','UPDATE'),
        has_table_privilege('ef_quiz_account_qa_runtime','ef_quiz_account_dev.chat_path_fixture_account','SELECT'),
        (SELECT count(*) FROM ef_quiz_account_dev.chat_path_fixture_account)") = 't|f|1' ]]
echo EF399_STANDING_DEV_GRANTS_AND_REVOKE_PASS
