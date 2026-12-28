-- EF-403: separate, additive candidate for the standing DEV account database.
-- No migration is run by importing the application. Apply/grant/retention review separately.
BEGIN;
CREATE TABLE ef_quiz_account_dev.chat_history_thread (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, account_id)
);
CREATE INDEX chat_history_thread_owner_latest
  ON ef_quiz_account_dev.chat_history_thread (account_id, updated_at DESC, id DESC);
CREATE TABLE ef_quiz_account_dev.chat_history_turn (
  conversation_id uuid NOT NULL,
  account_id uuid NOT NULL,
  request_id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY (MAXVALUE 4611686018427387903),
  user_text text NOT NULL CHECK (char_length(user_text) BETWEEN 1 AND 1200),
  assistant_text text NOT NULL CHECK (char_length(assistant_text) BETWEEN 1 AND 900),
  PRIMARY KEY (conversation_id, request_id),
  FOREIGN KEY (conversation_id, account_id)
    REFERENCES ef_quiz_account_dev.chat_history_thread(id, account_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX chat_history_turn_order
  ON ef_quiz_account_dev.chat_history_turn (conversation_id, position);
REVOKE ALL ON ef_quiz_account_dev.chat_history_thread, ef_quiz_account_dev.chat_history_turn FROM PUBLIC;
COMMIT;
