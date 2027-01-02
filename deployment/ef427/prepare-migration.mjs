// Generates a reviewable SQL artifact only. Does not connect to any database.
// Dry-run is default and always ROLLBACK; real application needs explicit flag
// and separate deployment authorization/verified target. No user rows or grants
// for analysis are inserted here.
import {readFile} from 'node:fs/promises';
const roles=['ef_derived_queue_qa','ef_derived_dispatch_qa','ef_derived_model_reader_qa','ef_derived_result_writer_qa','ef_derived_scope_operator_qa'];
const required=['memory_account_state','memory_grant','personal_memory','pattern_analysis_state','pattern_analysis_job','cognition_source','chat_logical_turn','chat_history_turn','chat_turn_attempt'];
const absent=['cognition_shown_receipt','derived_verified_shown_source','derived_fictional_scope','derived_model_source','derived_pattern_ui_scope','derived_worker_permit','derived_source_fingerprint'];
const files=['derived-ack.candidate.sql','derived-queue-acl.candidate.sql','derived-fictional-scope.candidate.sql','derived-dispatch-acl.candidate.sql','derived-model-source.candidate.sql','derived-result-writer.candidate.sql','derived-synthetic-registration.candidate.sql','derived-pattern-ui-scope.candidate.sql','derived-worker-permit.candidate.sql','derived-ui-runtime-acl.candidate.sql'];
if(process.argv.slice(2).some(x=>x!=='--apply')||process.argv.slice(2).length>1)throw Error('only --apply allowed');
const apply=process.argv.includes('--apply');
const root=new URL('../../server/src/account-path-dev/freeform-candidate/cognition-v02/',import.meta.url);
const chunks=[];
for(const f of files){
 const src=await readFile(new URL(f,root),'utf8');
 if((src.match(/^BEGIN;$/gm)??[]).length!==1||(src.match(/^COMMIT;$/gm)??[]).length!==1)throw Error('Unexpected transaction wrapper: '+f);
 chunks.push('-- '+f+'\n'+src.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''));
}
const a=xs=>xs.map(x=>"'"+x+"'").join(',');
console.log(`-- ef427 DEV only, ${apply?'explicit APPLY':'DRY-RUN; rolls back all objects and role grants'}
BEGIN;
SET LOCAL lock_timeout='450ms';
SET LOCAL statement_timeout='15s';
DO $check$
BEGIN
 IF current_database()<>'ef_quiz_qa_dev' OR current_user<>'postgres' OR inet_server_addr() IS NOT NULL OR current_setting('server_version_num')::integer<130000 THEN
   RAISE EXCEPTION 'wrong DEV database, role, transport or version';
 END IF;
 IF (SELECT count(*) FROM unnest(ARRAY[${a(required)}]) n WHERE to_regclass('ef_quiz_account_dev.'||n) IS NOT NULL)<> ${required.length}
   THEN RAISE EXCEPTION 'baseline missing'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[${a(absent)}]) n WHERE to_regclass('ef_quiz_account_dev.'||n) IS NOT NULL) THEN
   RAISE EXCEPTION 'already installed / inconsistent candidate schema'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN (${a(roles)})) THEN RAISE EXCEPTION 'worker role already exists'; END IF;
END
$check$;
${roles.map(r=>'CREATE ROLE '+r+' LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;').join('\n')}
-- DB-level CONNECT is revoked from PUBLIC in the real DEV cluster.\nGRANT CONNECT ON DATABASE ef_quiz_qa_dev TO ${roles.join(',')};\n${chunks.join('\n')}
-- Readback names and counts, never the contents of the user tables.
SELECT current_database() AS database, (SELECT count(*) FROM pg_roles WHERE rolname IN (${a(roles)})) AS worker_roles,
 (SELECT count(*) FROM unnest(ARRAY[${a(absent)}]) n WHERE to_regclass('ef_quiz_account_dev.'||n) IS NOT NULL) AS candidate_objects;
${apply?'COMMIT;':'ROLLBACK;'}
`);
