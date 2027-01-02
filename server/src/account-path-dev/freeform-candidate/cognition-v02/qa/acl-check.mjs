import {readCognitionEnrollment} from '../cognitionEnrollment.mjs';
import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const db=new PGlite(),S='ef_quiz_account_dev';
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY); CREATE ROLE ef_quiz_account_qa_runtime; GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_quiz_account_qa_runtime');
for(const p of ['../cognition-state.candidate.sql','../cognition-source.candidate.sql','../cognition-enrollment.candidate.sql','../cognition-runtime-acl.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
const r=await db.query(`select has_table_privilege('ef_quiz_account_qa_runtime','${S}.cognition_enrollment','SELECT') AS enrolled_read,has_table_privilege('ef_quiz_account_qa_runtime','${S}.cognition_enrollment','UPDATE') AS enrolled_write,has_column_privilege('ef_quiz_account_qa_runtime','${S}.chat_logical_turn','user_text','UPDATE') AS raw_rewrite,has_column_privilege('ef_quiz_account_qa_runtime','${S}.chat_logical_turn','status','UPDATE') AS status_write`);
assert.deepEqual(r.rows[0],{enrolled_read:true,enrolled_write:false,raw_rewrite:false,status_write:true});
await db.exec('SET ROLE ef_quiz_account_qa_runtime');
let locksOk=true;try{await db.query('SELECT * FROM '+S+'.cognition_enrollment FOR SHARE')}catch{locksOk=false}
assert.equal(locksOk,false);
const result=await db.transaction(tx=>readCognitionEnrollment(tx,'00000000-0000-4000-8000-000000000001'));assert.equal(result,null);await db.exec('RESET ROLE');await db.close();
console.log('PASS least privilege declared; IMPORTANT: SELECT-only enrollment cannot use FOR SHARE under real PG role; read-only shared advisory-lock lookup verified without expanding ACL; actual owner writer protocol and concurrency still need deployment review.');
