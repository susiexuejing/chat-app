-- DEV candidate after exact source views. Apply only after independent review.
-- This role cannot read original history tables, alter a grant, opt in a user,
-- change an epoch or rewrite a user-owned name/status. It commits reviewed results.
BEGIN;
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_derived_result_writer_qa;
GRANT SELECT ON ef_quiz_account_dev.derived_model_source,ef_quiz_account_dev.derived_running_job,
 ef_quiz_account_dev.memory_account_state,ef_quiz_account_dev.memory_grant,
 ef_quiz_account_dev.memory_job,ef_quiz_account_dev.memory_tombstone,
 ef_quiz_account_dev.personal_memory,ef_quiz_account_dev.memory_source,
 ef_quiz_account_dev.pattern_analysis_state,ef_quiz_account_dev.pattern_analysis_job,
 ef_quiz_account_dev.pattern_withdrawal,ef_quiz_account_dev.pattern_incident,
 ef_quiz_account_dev.pattern_discussion,ef_quiz_account_dev.personal_pattern,
 ef_quiz_account_dev.pattern_evidence,ef_quiz_account_dev.pattern_theory_reference TO ef_derived_result_writer_qa;
GRANT INSERT ON ef_quiz_account_dev.personal_memory,ef_quiz_account_dev.memory_source,ef_quiz_account_dev.memory_version,ef_quiz_account_dev.memory_index,
 ef_quiz_account_dev.pattern_incident,ef_quiz_account_dev.pattern_discussion,ef_quiz_account_dev.personal_pattern,ef_quiz_account_dev.pattern_evidence,ef_quiz_account_dev.pattern_theory_reference TO ef_derived_result_writer_qa;
GRANT SELECT(memory_id,account_id,memory_version,search_text,permission_epoch),UPDATE(memory_version,search_text,permission_epoch) ON ef_quiz_account_dev.memory_index TO ef_derived_result_writer_qa;
GRANT UPDATE(revision) ON ef_quiz_account_dev.memory_account_state TO ef_derived_result_writer_qa;
GRANT UPDATE(state) ON ef_quiz_account_dev.memory_job TO ef_derived_result_writer_qa;
GRANT UPDATE(revision,watermark) ON ef_quiz_account_dev.pattern_analysis_state TO ef_derived_result_writer_qa;
GRANT UPDATE(base_revision,status) ON ef_quiz_account_dev.pattern_analysis_job TO ef_derived_result_writer_qa;
-- FOR UPDATE on an existing incident is required by store; SELECT-only lock
-- would otherwise fail in PostgreSQL. Can change only revision; no status/text.
GRANT UPDATE(revision) ON ef_quiz_account_dev.pattern_incident TO ef_derived_result_writer_qa;
-- Pattern refresh preserves user_named name through existing store logic;
-- worker cannot mutate user_named or user_state.
GRANT UPDATE(name,description,uncertainty,revision,evidence_state,activity_state,visibility) ON ef_quiz_account_dev.personal_pattern TO ef_derived_result_writer_qa;
GRANT DELETE ON ef_quiz_account_dev.pattern_evidence,ef_quiz_account_dev.pattern_theory_reference TO ef_derived_result_writer_qa;
CREATE FUNCTION ef_quiz_account_dev.guard_derived_result_user_pattern() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_user='ef_derived_result_writer_qa' AND
  ((OLD.user_named AND NEW.name IS DISTINCT FROM OLD.name) OR
   (OLD.user_state IN ('rejected','withdrawn') AND NEW.visibility='visible')) THEN
  RAISE EXCEPTION 'user-owned pattern control' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END
$$;
CREATE TRIGGER derived_result_preserve_user_pattern BEFORE UPDATE ON ef_quiz_account_dev.personal_pattern
 FOR EACH ROW EXECUTE FUNCTION ef_quiz_account_dev.guard_derived_result_user_pattern();
COMMIT;
