-- Explicitly reviewed DEV migration only: provision distinct NOLOGIN group role
-- separately. The account and model owner roles never inherit this role.
-- Admission can SELECT metadata/verified committed matches and INSERT queue
-- references only; it cannot read a generated profile or write memory/patterns.
BEGIN;
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_derived_queue_qa;
-- The view owner verifies exact stored user/assistant text equality but the
-- queue role only sees IDs, revision epoch and order; no history text access.
CREATE VIEW ef_quiz_account_dev.derived_verified_shown_source WITH (security_barrier=true) AS
 SELECT r.account_id,r.conversation_id,r.turn_id,t.user_message_id,r.permission_epoch,h.position
 FROM ef_quiz_account_dev.cognition_shown_receipt r
 JOIN ef_quiz_account_dev.chat_logical_turn t ON t.account_id=r.account_id AND t.conversation_id=r.conversation_id AND t.turn_id=r.turn_id
 JOIN ef_quiz_account_dev.chat_turn_attempt a ON a.account_id=t.account_id AND a.conversation_id=t.conversation_id AND a.turn_id=t.turn_id AND a.attempt_id=t.committed_attempt_id AND a.permission_epoch=r.permission_epoch
 JOIN ef_quiz_account_dev.chat_history_turn h ON h.account_id=t.account_id AND h.conversation_id=t.conversation_id AND h.request_id=t.request_id AND h.user_text=t.user_text AND h.assistant_text=t.assistant_text
 WHERE t.status='committed' AND a.status='committed';
REVOKE ALL ON ef_quiz_account_dev.derived_verified_shown_source FROM PUBLIC;
GRANT SELECT ON ef_quiz_account_dev.derived_verified_shown_source,ef_quiz_account_dev.memory_account_state,
 ef_quiz_account_dev.memory_grant,ef_quiz_account_dev.memory_tombstone,
 ef_quiz_account_dev.pattern_analysis_state,ef_quiz_account_dev.pattern_withdrawal,
 ef_quiz_account_dev.memory_job,ef_quiz_account_dev.pattern_analysis_job
 TO ef_derived_queue_qa;
GRANT INSERT(account_id,job_id,dedup_key,grant_id,base_revision,permission_epoch,source_turn_ids,state)
 ON ef_quiz_account_dev.memory_job TO ef_derived_queue_qa;
GRANT INSERT(account_id,job_id,dedup_key,base_revision,permission_epoch,from_watermark,to_watermark,source_turn_ids,status)
 ON ef_quiz_account_dev.pattern_analysis_job TO ef_derived_queue_qa;
COMMIT;
