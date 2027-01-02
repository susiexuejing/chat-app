-- DEV candidate only. Account request path reads authorized personal memory and
-- lists/edits existing patterns. Distinct background writer role/ACL is NOT here.
-- No mutation of pre-existing chat/history, session, or enrollment permissions.
BEGIN;
GRANT SELECT ON ef_quiz_account_dev.memory_account_state,ef_quiz_account_dev.memory_grant,
 ef_quiz_account_dev.personal_memory,ef_quiz_account_dev.memory_source,ef_quiz_account_dev.memory_index,
 ef_quiz_account_dev.memory_tombstone TO ef_quiz_account_qa_runtime;
GRANT SELECT ON ef_quiz_account_dev.pattern_analysis_state,ef_quiz_account_dev.personal_pattern,
 ef_quiz_account_dev.pattern_incident,ef_quiz_account_dev.pattern_discussion,ef_quiz_account_dev.pattern_evidence,
 ef_quiz_account_dev.pattern_theory_reference TO ef_quiz_account_qa_runtime;
GRANT UPDATE(revision) ON ef_quiz_account_dev.pattern_analysis_state TO ef_quiz_account_qa_runtime;
GRANT UPDATE(name,user_named,user_state,visibility,revision) ON ef_quiz_account_dev.personal_pattern TO ef_quiz_account_qa_runtime;
COMMIT;
