-- Optional DEV operator role for a previously approved frozen scenario.
-- This view reveals hashes and references only, never a raw message.
BEGIN;
CREATE VIEW ef_quiz_account_dev.derived_source_fingerprint WITH (security_barrier=true) AS
 SELECT r.account_id,r.conversation_id,r.turn_id,r.user_message_id,r.permission_epoch,
 char_length(t.user_text)::int AS chars,encode(sha256(convert_to(t.user_text,'UTF8')),'hex') AS user_sha256
 FROM ef_quiz_account_dev.derived_verified_shown_source r
 JOIN ef_quiz_account_dev.chat_logical_turn t USING(account_id,conversation_id,turn_id,user_message_id);
REVOKE ALL ON ef_quiz_account_dev.derived_source_fingerprint FROM PUBLIC;
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_derived_scope_operator_qa;
GRANT SELECT ON ef_quiz_account_dev.derived_source_fingerprint,ef_quiz_account_dev.derived_fictional_scope,
 ef_quiz_account_dev.cognition_source,ef_quiz_account_dev.cognition_source_revocation TO ef_derived_scope_operator_qa;
GRANT INSERT(account_id,conversation_id,turn_id,user_message_id,experiment_id,purpose,expected_user_sha256,permission_epoch,approval_ref,expires_at)
 ON ef_quiz_account_dev.derived_fictional_scope TO ef_derived_scope_operator_qa;
GRANT INSERT(account_id,source_ref,conversation_id,turn_id,message_id,span_start,span_end,source_version,quote_hash,status)
 ON ef_quiz_account_dev.cognition_source TO ef_derived_scope_operator_qa;
-- Revocation can be a distinct controlled operation; this role does not alter
-- an existing grant, expiration, original history, or reviewed personal data.
COMMIT;
