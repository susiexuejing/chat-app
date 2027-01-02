-- DEV-only after reviewed source scopes. No unrestricted database text access.
-- Dedicated model source reader sees only explicitly approved, exact synthetic
-- original excerpts registered by the independent source authority.
BEGIN;
CREATE VIEW ef_quiz_account_dev.derived_model_source WITH (security_barrier=true) AS
 SELECT q.account_id,q.purpose,q.permission_epoch,q.experiment_id,q.conversation_id,q.turn_id,q.user_message_id,v.position,
 s.source_ref,s.source_version,s.quote_hash,
 substring(t.user_text FROM s.span_start+1 FOR s.span_end-s.span_start) AS quote,
 to_char(t.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS discussion_date,
 to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
 FROM ef_quiz_account_dev.derived_authorized_fictional_source q
 JOIN ef_quiz_account_dev.derived_verified_shown_source v USING(account_id,conversation_id,turn_id,user_message_id,permission_epoch)
 JOIN ef_quiz_account_dev.cognition_source s ON s.account_id=q.account_id AND s.conversation_id=q.conversation_id AND s.turn_id=q.turn_id AND s.message_id=q.user_message_id
 JOIN ef_quiz_account_dev.chat_logical_turn t ON t.account_id=q.account_id AND t.conversation_id=q.conversation_id AND t.turn_id=q.turn_id AND t.user_message_id=q.user_message_id
 WHERE s.status='active' AND s.span_end-s.span_start<=600 AND s.span_end<=char_length(t.user_text)
 AND s.source_version='u-v1:'||encode(sha256(convert_to(t.user_text,'UTF8')),'hex')
 AND s.quote_hash=encode(sha256(convert_to(substring(t.user_text FROM s.span_start+1 FOR s.span_end-s.span_start),'UTF8')),'hex')
 AND NOT EXISTS (SELECT 1 FROM ef_quiz_account_dev.cognition_source_revocation x WHERE x.account_id=s.account_id AND x.message_id=s.message_id AND x.span_start<s.span_end AND x.span_end>s.span_start);
REVOKE ALL ON ef_quiz_account_dev.derived_model_source FROM PUBLIC,ef_derived_queue_qa,ef_derived_dispatch_qa,ef_quiz_account_qa_runtime;
GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_derived_model_reader_qa;
-- Running job metadata view rechecks its independent purpose grant, current
-- revision and epoch; all job sources must have a single current shown epoch.
CREATE VIEW ef_quiz_account_dev.derived_running_job WITH (security_barrier=true) AS
 SELECT j.account_id,j.job_id,'memory_extract'::text AS purpose,j.state AS status,j.base_revision,j.permission_epoch,j.source_turn_ids,
 g.source_scope,q.source_permission_epoch,q.experiment_id
 FROM ef_quiz_account_dev.memory_job j
 JOIN ef_quiz_account_dev.memory_account_state s ON s.account_id=j.account_id AND s.revision=j.base_revision AND s.permission_epoch=j.permission_epoch
 JOIN ef_quiz_account_dev.memory_grant g ON g.account_id=j.account_id AND g.grant_id=j.grant_id AND g.purpose='memory_extract' AND g.status='active' AND g.permission_epoch=s.permission_epoch AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp())
 CROSS JOIN LATERAL (SELECT min(q.permission_epoch) AS source_permission_epoch,count(*) AS n,count(DISTINCT q.permission_epoch) AS epochs,min(q.experiment_id) AS experiment_id,count(DISTINCT q.experiment_id) AS experiments
  FROM ef_quiz_account_dev.derived_authorized_fictional_source q WHERE q.account_id=j.account_id AND q.purpose='memory_extract' AND q.turn_id=ANY(j.source_turn_ids)) q
 WHERE j.state='running' AND q.n=cardinality(j.source_turn_ids) AND q.epochs=1 AND q.experiments=1
 AND NOT EXISTS(SELECT 1 FROM ef_quiz_account_dev.memory_tombstone t WHERE t.account_id=j.account_id AND t.target_kind='personalization')
 UNION ALL
 SELECT j.account_id,j.job_id,'mode_path_analysis'::text,j.status,j.base_revision,j.permission_epoch,j.source_turn_ids,NULL::uuid[],q.source_permission_epoch,q.experiment_id
 FROM ef_quiz_account_dev.pattern_analysis_job j
 JOIN ef_quiz_account_dev.pattern_analysis_state s ON s.account_id=j.account_id AND s.revision=j.base_revision AND s.permission_epoch=j.permission_epoch AND s.watermark=j.from_watermark AND s.analysis_enabled=true
 CROSS JOIN LATERAL (SELECT min(q.permission_epoch) AS source_permission_epoch,count(*) AS n,count(DISTINCT q.permission_epoch) AS epochs,min(q.experiment_id) AS experiment_id,count(DISTINCT q.experiment_id) AS experiments
  FROM ef_quiz_account_dev.derived_authorized_fictional_source q WHERE q.account_id=j.account_id AND q.purpose='mode_path_analysis' AND q.turn_id=ANY(j.source_turn_ids)) q
 WHERE j.status='running' AND q.n=cardinality(j.source_turn_ids) AND q.epochs=1 AND q.experiments=1
 AND NOT EXISTS(SELECT 1 FROM ef_quiz_account_dev.pattern_withdrawal t WHERE t.account_id=j.account_id AND t.target_kind='analysis');
REVOKE ALL ON ef_quiz_account_dev.derived_running_job FROM PUBLIC,ef_derived_queue_qa,ef_derived_dispatch_qa,ef_quiz_account_qa_runtime;
GRANT SELECT ON ef_quiz_account_dev.derived_model_source,ef_quiz_account_dev.derived_running_job TO ef_derived_model_reader_qa;
COMMIT;
