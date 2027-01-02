-- DEV candidate after source scope; separate role, no browser/account runtime
-- inheritance. Claim queue references, not original text or derived profile.
BEGIN;
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_derived_dispatch_qa;
GRANT SELECT ON ef_quiz_account_dev.derived_authorized_fictional_source,
 ef_quiz_account_dev.memory_job,ef_quiz_account_dev.pattern_analysis_job,
 ef_quiz_account_dev.memory_account_state,ef_quiz_account_dev.memory_grant,
 ef_quiz_account_dev.memory_tombstone,ef_quiz_account_dev.pattern_analysis_state,
 ef_quiz_account_dev.pattern_withdrawal TO ef_derived_dispatch_qa;
GRANT UPDATE(state,base_revision) ON ef_quiz_account_dev.memory_job TO ef_derived_dispatch_qa;
GRANT UPDATE(status,base_revision) ON ef_quiz_account_dev.pattern_analysis_job TO ef_derived_dispatch_qa;
COMMIT;
