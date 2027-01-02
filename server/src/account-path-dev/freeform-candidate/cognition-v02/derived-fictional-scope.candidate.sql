-- DEV candidate only, after derived-queue-acl. A separate authorized operator
-- records exact synthetic source IDs and SHA256 from the frozen scenario.
-- A message prefix, model assertion, or cognition enrollment alone is NOT a
-- source grant. Neither the queue nor account UI can create this authorization.
-- Operator inserts/revokes under the matching exclusive per-account advisory
-- lock (memory_extract/personalize_chat: 426; mode_path_analysis: 427).
BEGIN;
CREATE TABLE ef_quiz_account_dev.derived_fictional_scope (
 account_id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 user_message_id uuid NOT NULL,
 experiment_id text NOT NULL CHECK(char_length(btrim(experiment_id)) BETWEEN 1 AND 120),
 purpose text NOT NULL CHECK(purpose IN ('memory_extract','personalize_chat','mode_path_analysis')),
 expected_user_sha256 text NOT NULL CHECK(expected_user_sha256 ~ '^[0-9a-f]{64}$'),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 approval_ref text NOT NULL CHECK(char_length(btrim(approval_ref)) BETWEEN 1 AND 120),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 PRIMARY KEY(account_id,conversation_id,turn_id,purpose),
 FOREIGN KEY(account_id,conversation_id,turn_id)
 REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id) ON DELETE CASCADE
);
REVOKE ALL ON ef_quiz_account_dev.derived_fictional_scope FROM PUBLIC,ef_derived_queue_qa,ef_quiz_account_qa_runtime;
CREATE VIEW ef_quiz_account_dev.derived_authorized_fictional_source WITH (security_barrier=true) AS
 SELECT q.account_id,q.conversation_id,q.turn_id,q.user_message_id,q.purpose,q.permission_epoch,q.experiment_id,r.position
 FROM ef_quiz_account_dev.derived_fictional_scope q
 JOIN ef_quiz_account_dev.derived_verified_shown_source r USING(account_id,conversation_id,turn_id,user_message_id,permission_epoch)
 JOIN ef_quiz_account_dev.chat_logical_turn t USING(account_id,conversation_id,turn_id,user_message_id)
 WHERE q.revoked_at IS NULL AND q.expires_at>clock_timestamp()
 AND q.expected_user_sha256=encode(sha256(convert_to(t.user_text,'UTF8')),'hex');
REVOKE ALL ON ef_quiz_account_dev.derived_authorized_fictional_source FROM PUBLIC;
GRANT SELECT ON ef_quiz_account_dev.derived_authorized_fictional_source TO ef_derived_queue_qa,ef_quiz_account_qa_runtime;
COMMIT;
