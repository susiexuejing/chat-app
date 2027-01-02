-- Proposal only, not executed in DEV. Exact existing DEV account runtime role.
-- Separate deployment operator applies after confirmed target/schema review.
BEGIN;
GRANT SELECT ON ef_quiz_account_dev.cognition_enrollment TO ef_quiz_account_qa_runtime;
GRANT SELECT,INSERT ON ef_quiz_account_dev.chat_context_state,ef_quiz_account_dev.chat_logical_turn,
 ef_quiz_account_dev.chat_turn_attempt,ef_quiz_account_dev.chat_context_op,ef_quiz_account_dev.cognition_source,
 ef_quiz_account_dev.cognition_source_revocation,ef_quiz_account_dev.cognition_source_cleanup TO ef_quiz_account_qa_runtime;
GRANT UPDATE(revision,permission_epoch,context,active_turn_id,updated_at) ON ef_quiz_account_dev.chat_context_state TO ef_quiz_account_qa_runtime;
GRANT UPDATE(status,assistant_message_id,assistant_text,committed_attempt_id,committed_at) ON ef_quiz_account_dev.chat_logical_turn TO ef_quiz_account_qa_runtime;
GRANT UPDATE(status,expected_revision,finished_at,provider_request_id,provider_model,input_tokens,output_tokens) ON ef_quiz_account_dev.chat_turn_attempt TO ef_quiz_account_qa_runtime;
GRANT UPDATE(status) ON ef_quiz_account_dev.cognition_source TO ef_quiz_account_qa_runtime;
GRANT UPDATE(state,completed_at) ON ef_quiz_account_dev.cognition_source_cleanup TO ef_quiz_account_qa_runtime;
-- No DELETE/TRUNCATE, owner/identity rewrites, enrollment mutation or global permissions.
COMMIT;
