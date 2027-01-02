-- EF426/427 candidate: durable source eligibility after an actual UI shown
-- acknowledgement. No text, credentials, grant, model calls, or new visibility.
BEGIN;
CREATE TABLE ef_quiz_account_dev.cognition_shown_receipt (
 account_id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 shown_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,conversation_id,turn_id),
 FOREIGN KEY(account_id,conversation_id,turn_id)
 REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id) ON DELETE CASCADE
);
REVOKE ALL ON ef_quiz_account_dev.cognition_shown_receipt FROM PUBLIC;
-- Existing account runtime may append/read receipt, never modify or delete it.
GRANT SELECT,INSERT(account_id,conversation_id,turn_id,permission_epoch)
 ON ef_quiz_account_dev.cognition_shown_receipt TO ef_quiz_account_qa_runtime;
COMMIT;
