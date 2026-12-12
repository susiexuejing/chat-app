-- EF-399 candidate for the existing DEV account database only. Not applied or
-- granted by chat deployments. The standing DEV runtime and grants are a separate review.
BEGIN;
-- No enrollment is part of this candidate. Only a separate fixture owner may
-- insert a time-limited row. The application runtime is read-only on this table.
CREATE TABLE ef_quiz_account_dev.chat_path_fixture_account (
  account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON ef_quiz_account_dev.chat_path_fixture_account FROM PUBLIC;
CREATE TABLE ef_quiz_account_dev.chat_path_preference (
  account_id uuid PRIMARY KEY REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  capture_enabled boolean NOT NULL DEFAULT false
);
REVOKE ALL ON ef_quiz_account_dev.chat_path_preference FROM PUBLIC;
CREATE TABLE ef_quiz_account_dev.chat_path_observation (
  id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  pattern_key text NOT NULL CHECK (pattern_key='carry-responsibility-first'),
  summary jsonb NOT NULL CHECK (summary IN (
    '{"context":"meeting-no-reply","reaction":"questioned-own-words","followThrough":null}'::jsonb,
    '{"context":"meeting-no-reply","reaction":"questioned-own-words","followThrough":"asked-for-views"}'::jsonb,
    '{"context":"message-no-reply","reaction":"questioned-own-words","followThrough":null}'::jsonb,
    '{"context":"extra-task-assigned","reaction":"took-on-extra-work","followThrough":null}'::jsonb,
    '{"context":"extra-task-assigned","reaction":"took-on-extra-work","followThrough":"asked-about-ownership"}'::jsonb
  )),
  prior_id uuid,
  unlinked_at timestamptz,
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  note text NOT NULL DEFAULT '' CHECK (char_length(note)<=500),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE (account_id, request_id)
);
CREATE INDEX chat_path_observation_owner_history
  ON ef_quiz_account_dev.chat_path_observation(account_id,pattern_key,created_at DESC,id DESC);
CREATE TABLE ef_quiz_account_dev.chat_path_continuation (
  account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  path_id uuid NOT NULL REFERENCES ef_quiz_account_dev.chat_path_observation(id) ON DELETE CASCADE,
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  revision integer NOT NULL CHECK (revision>0),
  PRIMARY KEY (account_id,request_id)
);
REVOKE ALL ON ef_quiz_account_dev.chat_path_continuation FROM PUBLIC;
REVOKE ALL ON ef_quiz_account_dev.chat_path_observation FROM PUBLIC;
COMMIT;
