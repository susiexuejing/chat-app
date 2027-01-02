-- EF-425 DESIGN CANDIDATE ONLY. Do not apply from app import.
-- Existing history tables remain intact. Scope verified by application for
-- registered draft/new conversation and by (conversation_id,account_id) for history.
-- Draft IDs cannot be FK-ed to history_thread before a successful first exchange:
-- EF-403 guarantees that an empty new chat never becomes visible history.
BEGIN;
CREATE TABLE ef_quiz_account_dev.chat_context_state (
 account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id) ON DELETE CASCADE,
 conversation_id uuid NOT NULL,
 permission_epoch bigint NOT NULL CHECK(permission_epoch >= 0),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0),
 context jsonb NOT NULL DEFAULT '{"facts":[],"unknowns":[],"constraints":[],"suppressed_refs":[],"status":"open"}'::jsonb
   CHECK(jsonb_typeof(context)='object'),
 active_turn_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id, conversation_id),
 UNIQUE(conversation_id)
);
CREATE TABLE ef_quiz_account_dev.chat_logical_turn (
 account_id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 request_id uuid NOT NULL,
 user_message_id uuid NOT NULL,
 user_text text NOT NULL CHECK(char_length(btrim(user_text)) BETWEEN 1 AND 1200),
 status text NOT NULL CHECK(status IN ('accepted','failed','cancelled','committed')),
 accept_revision bigint NOT NULL CHECK(accept_revision>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 committed_at timestamptz,
 assistant_message_id uuid,
 assistant_text text CHECK(assistant_text IS NULL OR char_length(btrim(assistant_text)) BETWEEN 1 AND 900),
 committed_attempt_id uuid,
 PRIMARY KEY(account_id, conversation_id, turn_id),
 UNIQUE(account_id, conversation_id, request_id),
 UNIQUE(account_id, conversation_id, user_message_id),
 UNIQUE(account_id, conversation_id, assistant_message_id),
 FOREIGN KEY(account_id, conversation_id) REFERENCES ef_quiz_account_dev.chat_context_state(account_id,conversation_id) ON DELETE CASCADE,
 CHECK((status='committed' AND assistant_message_id IS NOT NULL AND assistant_text IS NOT NULL AND committed_at IS NOT NULL AND committed_attempt_id IS NOT NULL) OR (status<>'committed' AND assistant_message_id IS NULL AND assistant_text IS NULL AND committed_at IS NULL AND committed_attempt_id IS NULL))
);
CREATE TABLE ef_quiz_account_dev.chat_turn_attempt (
 account_id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 attempt_id uuid NOT NULL,
 expected_revision bigint NOT NULL CHECK(expected_revision>=0),
 permission_epoch bigint NOT NULL CHECK(permission_epoch>=0),
 status text NOT NULL CHECK(status IN ('running','failed','cancelled','committed')),
 safe_error_code text,
 provider_request_id text,
 provider_model text,
 input_tokens bigint CHECK(input_tokens>=0),
 output_tokens bigint CHECK(output_tokens>=0),
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 PRIMARY KEY(account_id, conversation_id, attempt_id),
 UNIQUE(account_id, conversation_id, turn_id, attempt_id),
 FOREIGN KEY(account_id,conversation_id,turn_id) REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX chat_turn_attempt_one_running
 ON ef_quiz_account_dev.chat_turn_attempt(account_id, conversation_id) WHERE status='running';
ALTER TABLE ef_quiz_account_dev.chat_logical_turn ADD CONSTRAINT chat_turn_committed_attempt_fk
 FOREIGN KEY(account_id,conversation_id,turn_id,committed_attempt_id)
 REFERENCES ef_quiz_account_dev.chat_turn_attempt(account_id,conversation_id,turn_id,attempt_id)
 DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ef_quiz_account_dev.chat_context_state ADD CONSTRAINT chat_state_active_turn_fk
 FOREIGN KEY(account_id,conversation_id,active_turn_id)
 REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id)
 DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE ef_quiz_account_dev.chat_context_op (
 account_id uuid NOT NULL,
 conversation_id uuid NOT NULL,
 op_id uuid NOT NULL,
 turn_id uuid NOT NULL,
 applied_revision bigint NOT NULL CHECK(applied_revision>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,conversation_id,op_id),
 FOREIGN KEY(account_id,conversation_id,turn_id) REFERENCES ef_quiz_account_dev.chat_logical_turn(account_id,conversation_id,turn_id) ON DELETE CASCADE
);
-- Deliberately no grants or service role changes in this candidate. Review the
-- deployed role/ACL and retention/deletion policy independently before migration.
REVOKE ALL ON ef_quiz_account_dev.chat_context_state,ef_quiz_account_dev.chat_logical_turn,
 ef_quiz_account_dev.chat_turn_attempt,ef_quiz_account_dev.chat_context_op FROM PUBLIC;
COMMIT;
