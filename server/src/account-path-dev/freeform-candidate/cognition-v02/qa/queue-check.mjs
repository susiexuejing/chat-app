import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createDerivedQueueAdmission} from '../derivedQueueAdmission.mjs';
import {createDerivedAdmissionSweep} from '../derivedAdmissionSweep.mjs';
import {createDerivedFictionalScope} from '../derivedFictionalScope.mjs';
import {createDerivedDispatchClaim} from '../derivedDispatchClaim.mjs';
import {createDerivedModelSources,makeRunningJobResolver} from '../derivedModelSources.mjs';
const db=new PGlite(),S='ef_quiz_account_dev',id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=id(1),B=id(2),C=id(3),D=id(4);
await db.exec('CREATE SCHEMA '+S+'; CREATE TABLE '+S+'.account(id uuid PRIMARY KEY); CREATE ROLE ef_quiz_account_qa_runtime; CREATE ROLE ef_derived_queue_qa; CREATE ROLE ef_derived_dispatch_qa; CREATE ROLE ef_derived_model_reader_qa');
for(const p of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql','../personal-memory.candidate.sql','../pattern-path.candidate.sql','../derived-ack.candidate.sql','../cognition-source.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
for(const [a,c] of [[A,C],[B,D]]){await db.query('INSERT INTO '+S+'.account VALUES($1)',[a]);await db.query("INSERT INTO "+S+".chat_context_state(account_id,conversation_id,permission_epoch) VALUES($1,$2,1)",[a,c]);await db.query("INSERT INTO "+S+".chat_history_thread(id,account_id,title) VALUES($1,$2,'虚构测试')",[c,a]);}
async function receipt(a,c,n,shown=true){const t=id(n),r=id(n+1),u=id(n+2),at=id(n+3),m=id(n+4);await db.query("INSERT INTO "+S+".chat_logical_turn(account_id,conversation_id,turn_id,request_id,user_message_id,user_text,status,accept_revision) VALUES($1,$2,$3,$4,$5,'虚构输入','accepted',1)",[a,c,t,r,u]);await db.query("INSERT INTO "+S+".chat_turn_attempt(account_id,conversation_id,turn_id,attempt_id,expected_revision,permission_epoch,status) VALUES($1,$2,$3,$4,1,1,'committed')",[a,c,t,at]);await db.query("UPDATE "+S+".chat_logical_turn SET status='committed',assistant_message_id=$2,assistant_text='虚构回复',committed_attempt_id=$3,committed_at=now() WHERE turn_id=$1",[t,m,at]);await db.query("INSERT INTO "+S+".chat_history_turn(conversation_id,account_id,request_id,user_text,assistant_text) VALUES($1,$2,$3,'虚构输入','虚构回复')",[c,a,r]);if(shown)await db.query('INSERT INTO '+S+'.cognition_shown_receipt(account_id,conversation_id,turn_id,permission_epoch) VALUES($1,$2,$3,1)',[a,c,t]);return{turn_id:t,conversation_id:c};}
const first=await receipt(A,C,10),second=await receipt(A,C,20),notShown=await receipt(A,C,30,false),other=await receipt(B,D,40);
await db.query('INSERT INTO '+S+'.memory_account_state(account_id) VALUES($1)',[A]);await db.query("INSERT INTO "+S+".memory_grant(account_id,grant_id,purpose,category_scope,sensitivity_scope,consent_source_ref,status,permission_epoch) VALUES($1,$2,'memory_extract',ARRAY['life_event'],ARRAY['ordinary'],$3,'active',0)",[A,id(90),id(91)]);await db.query('INSERT INTO '+S+'.pattern_analysis_state(account_id,analysis_enabled) VALUES($1,true)',[A]);
await db.exec(await readFile(new URL('../derived-queue-acl.candidate.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../derived-fictional-scope.candidate.sql',import.meta.url),'utf8'));
const digest=createHash('sha256').update('虚构输入','utf8').digest('hex');
async function approve(t,msg,purpose,d=digest,until='1 hour'){return db.query('INSERT INTO '+S+".derived_fictional_scope(account_id,conversation_id,turn_id,user_message_id,experiment_id,purpose,expected_user_sha256,permission_epoch,approval_ref,expires_at) VALUES($1,$2,$3,$4,'fixture-run',$5,$6,1,'synthetic frozen QA matrix',clock_timestamp()+$7::interval)",[A,C,t.turn_id,msg,purpose,d,until]);}
for(const [t,msg] of [[first,id(12)],[second,id(22)]])for(const purpose of ['memory_extract','mode_path_analysis'])await approve(t,msg,purpose);
await approve(first,id(12),'personalize_chat','0'.repeat(64)); // exact ID, wrong digest
await approve(second,id(22),'personalize_chat',digest,'-1 second'); // expired
await approve(notShown,id(32),'memory_extract'); // approved but never shown
await db.exec('SET ROLE ef_derived_queue_qa');
const sourceScope=createDerivedFictionalScope({enabled:true,environment:'DEV'}),auth={account_id:A,permission_epoch:1,experiment_id:'fixture-run'};
const ref=(t,m)=>({...t,user_message_id:m,account_id:A});
assert.equal(await sourceScope(db,auth,'memory_extract',ref(first,id(12))),true);
assert.equal(await sourceScope(db,auth,'personalize_chat',ref(first,id(12))),false);
assert.equal(await sourceScope(db,auth,'personalize_chat',ref(second,id(22))),false);
assert.equal(await sourceScope(db,auth,'memory_extract',ref(notShown,id(32))),false);
assert.equal(await sourceScope(db,auth,'memory_extract',ref(first,id(22))),false);
assert.equal(await sourceScope(db,{...auth,permission_epoch:2},'memory_extract',ref(first,id(12))),false);
assert.equal(await sourceScope(db,{...auth,experiment_id:'different-experiment'},'memory_extract',ref(first,id(12))),false);
assert.equal(await sourceScope(db,{...auth,account_id:B},'memory_extract',ref(first,id(12))),false);
assert.equal(await sourceScope(db,auth,'memory_extract',{...other,user_message_id:id(42)}),false);
const scopeAcl=(await db.query("SELECT has_table_privilege(current_user,'"+S+".derived_fictional_scope','SELECT,INSERT,UPDATE,DELETE') reg,has_table_privilege(current_user,'"+S+".derived_authorized_fictional_source','SELECT') view")).rows[0];assert.deepEqual(scopeAcl,{reg:false,view:true});
// PostgreSQL 13 rejects the implicit reserved output alias `position` even
// though the newer PGlite parser accepts it. Keep the actual SQL shape fenced.
let checkedPositionProjections=0;
const pg13Transaction=work=>db.transaction(tx=>work({query:(query,params)=>{
 if(/\b(?:r|h)\.position::text/.test(query)){
  assert.doesNotMatch(query,/\b(?:r|h)\.position::text\s+position\b/i);
  if(/\b(?:r|h)\.position::text AS "position"/.test(query))checkedPositionProjections++;
 }
 return tx.query(query,params);
}}));
let sourceAllowed=true,epoch=1;
const worker=createDerivedQueueAdmission({enabled:true,environment:'DEV',transaction:pg13Transaction,authorize:async(_tx,p,c)=>p==='trusted-A'&&c===C?{account_id:A,conversation_id:C,permission_epoch:epoch,experiment_id:'fixture-run'}:null,authorizeSource:async(tx,a,p,s)=>sourceAllowed&&await sourceScope(tx,a,p,s),verifyStorage:async()=>true,minNewTurns:2});
assert.deepEqual(await worker('trusted-A',notShown),{memory:{status:'skipped'},pattern:{status:'skipped'}});
assert.deepEqual(await worker('trusted-A',other),{memory:{status:'skipped'},pattern:{status:'skipped'}});
const sweep=createDerivedAdmissionSweep({enabled:true,environment:'DEV',transaction:f=>db.transaction(f),authorizeSweep:async(_tx,p)=>p==='trusted-A'?{account_id:A,permission_epoch:epoch,experiment_id:'fixture-run'}:null,verifyStorage:async()=>true,admit:worker,maxBatch:1});
assert.equal((await sweep('other')).status,'denied');
const recovered=await sweep('trusted-A');assert.equal(recovered.status,'complete');assert.equal(recovered.has_more,true);assert.equal(recovered.outcomes[0].memory,'queued');
const one=await worker('trusted-A',first);assert.equal(one.memory.status,'duplicate');assert.equal(one.pattern.status,'skipped');
const replay2=await sweep('trusted-A',{after:recovered.cursor});assert.equal(replay2.status,'complete');assert.equal(replay2.has_more,false);assert.equal(replay2.outcomes[0].memory,'queued');assert.equal(replay2.outcomes[0].pattern,'queued');
const two=await worker('trusted-A',second);assert.equal(two.memory.status,'duplicate');assert.equal(two.pattern.status,'duplicate');
const dup=await worker('trusted-A',second);assert.equal(dup.memory.status,'duplicate');assert.equal(dup.pattern.status,'duplicate');
assert.equal(JSON.stringify(dup).includes('虚构'),false);
const counts=await db.query('SELECT (SELECT count(*)::int FROM '+S+'.memory_job) m,(SELECT count(*)::int FROM '+S+'.pattern_analysis_job) p');assert.deepEqual(counts.rows[0],{m:2,p:1});
sourceAllowed=false;assert.deepEqual(await worker('trusted-A',second),{memory:{status:'skipped'},pattern:{status:'skipped'}});sourceAllowed=true;epoch=2;assert.deepEqual(await worker('trusted-A',second),{memory:{status:'skipped'},pattern:{status:'skipped'}});epoch=1;
const acl=(await db.query("SELECT has_table_privilege(current_user,'"+S+".personal_memory','INSERT') m,has_table_privilege(current_user,'"+S+".personal_pattern','UPDATE') p,has_any_column_privilege(current_user,'"+S+".chat_history_turn','SELECT') raw,has_table_privilege(current_user,'"+S+".chat_history_turn','UPDATE') h,has_any_column_privilege(current_user,'"+S+".memory_job','UPDATE') mu,has_any_column_privilege(current_user,'"+S+".pattern_analysis_job','UPDATE') pu,has_column_privilege(current_user,'"+S+".memory_job','job_id','INSERT') ji")).rows[0];assert.deepEqual(acl,{m:false,p:false,raw:false,h:false,mu:false,pu:false,ji:true});
await db.exec('RESET ROLE');
await db.exec(await readFile(new URL('../derived-dispatch-acl.candidate.sql',import.meta.url),'utf8'));
await db.exec('SET ROLE ef_derived_dispatch_qa');
const dispatch=createDerivedDispatchClaim({enabled:true,environment:'DEV',transaction:f=>db.transaction(f),authorizeWorker:async(_tx,p)=>p==='worker-A'?{account_id:A,permission_epoch:epoch,experiment_id:'fixture-run'}:null,verifyStorage:async()=>true});
assert.equal((await dispatch('worker-B',{purpose:'memory_extract',job_id:one.memory.job_id})).status,'denied');
assert.equal((await dispatch('worker-A',{purpose:'memory_extract',job_id:one.memory.job_id,account_id:B})).status,'invalid');
const claimed=await dispatch('worker-A',{purpose:'memory_extract',job_id:one.memory.job_id});
assert.equal(claimed.status,'claimed');assert.deepEqual(claimed.source_turn_ids,[first.turn_id]);
assert.equal((await dispatch('worker-A',{purpose:'memory_extract',job_id:one.memory.job_id})).status,'not_queued');
const claimPattern=await dispatch('worker-A',{purpose:'mode_path_analysis',job_id:two.pattern.job_id});assert.equal(claimPattern.status,'claimed');
assert.equal((await dispatch('worker-A',{purpose:'mode_path_analysis',job_id:two.pattern.job_id})).status,'not_queued');
assert.equal(JSON.stringify(claimPattern).includes('虚构'),false);
const dispatchACL=(await db.query("SELECT has_any_column_privilege(current_user,'"+S+".chat_history_turn','SELECT') raw,has_any_column_privilege(current_user,'"+S+".personal_memory','UPDATE') mem,has_any_column_privilege(current_user,'"+S+".personal_pattern','UPDATE') pat,has_column_privilege(current_user,'"+S+".memory_job','state','UPDATE') state,has_column_privilege(current_user,'"+S+".memory_job','source_turn_ids','UPDATE') ids")).rows[0];assert.deepEqual(dispatchACL,{raw:false,mem:false,pat:false,state:true,ids:false});
await db.exec('RESET ROLE');
for(const [t,msg,n] of [[first,id(12),110],[second,id(22),120]]){
 await db.query('INSERT INTO '+S+".cognition_source(account_id,source_ref,conversation_id,turn_id,message_id,span_start,span_end,source_version,quote_hash,status) VALUES($1,$2,$3,$4,$5,0,4,$6,$7,'active')",[A,id(n),C,t.turn_id,msg,'u-v1:'+digest,digest]);
}
await db.exec(await readFile(new URL('../derived-model-source.candidate.sql',import.meta.url),'utf8'));
await db.exec('SET ROLE ef_derived_model_reader_qa');
const readModel=createDerivedModelSources({enabled:true,environment:'DEV',transaction:f=>db.transaction(f),resolveRunningJob:makeRunningJobResolver({authorizeWorker:async(_tx,p)=>p==='model-A'?{account_id:A,source_permission_epoch:1,experiment_id:'fixture-run'}:null}),verifyStorage:async()=>true});
const modelArgs={proof:'model-A',job_id:two.pattern.job_id,purpose:'mode_path_analysis'};
assert.equal(await readModel.read({...modelArgs,proof:'other'}),null);
const mr=await readModel.read(modelArgs);assert.equal(mr.sources.length,2);assert.equal(mr.sources[0].quote,'虚构输入');assert.equal(await readModel.verify({...modelArgs,receipt:mr.receipt}),true);assert.equal(await readModel.verify({...modelArgs,receipt:{}}),false);
assert.equal(Object.isFrozen(mr.sources[0]),true);
const readerACL=(await db.query("SELECT has_any_column_privilege(current_user,'"+S+".chat_history_turn','SELECT') raw,has_any_column_privilege(current_user,'"+S+".cognition_source','SELECT,INSERT,UPDATE') registry,has_any_column_privilege(current_user,'"+S+".personal_pattern','UPDATE') writes")).rows[0];assert.deepEqual(readerACL,{raw:false,registry:false,writes:false});
await db.exec('RESET ROLE');
await db.query('INSERT INTO '+S+'.cognition_source_revocation(account_id,message_id,span_start,span_end) VALUES($1,$2,0,1)',[A,id(12)]);
await db.exec('SET ROLE ef_derived_model_reader_qa');assert.equal(await readModel.verify({...modelArgs,receipt:mr.receipt}),false);assert.equal(await readModel.read(modelArgs),null);
await db.exec('RESET ROLE');
await db.query("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='memory_extract'",[A,second.turn_id]);
await db.exec('SET ROLE ef_derived_dispatch_qa');
assert.equal((await dispatch('worker-A',{purpose:'memory_extract',job_id:two.memory.job_id})).status,'denied');
await db.exec('RESET ROLE');await db.query("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='memory_extract'",[A,first.turn_id]);await db.exec('SET ROLE ef_derived_queue_qa');assert.equal(await sourceScope(db,auth,'memory_extract',ref(first,id(12))),false);assert.equal(await sourceScope(db,auth,'mode_path_analysis',ref(first,id(12))),true);
await db.exec('RESET ROLE');await db.query("UPDATE "+S+".memory_grant SET status='revoked' WHERE account_id=$1",[A]);await db.query("UPDATE "+S+".pattern_analysis_state SET analysis_enabled=false WHERE account_id=$1",[A]);await db.exec('SET ROLE ef_derived_queue_qa');
assert.deepEqual(await worker('trusted-A',second),{memory:{status:'skipped'},pattern:{status:'skipped'}});
console.log('PASS actual isolated queue admission: exact shown committed sources, independent purposes, min threshold, replay dedup, source revocation, permission epoch, no memory/pattern mutation; exact SHA256 per purpose, wrong hash/ID/epoch, expiry, revoke and not-shown blocked; durable single claim, no retry when running, dispatch role cannot read raw or write derived; model reader receives verified synthetic quotes only and revoked span invalidates issued receipt.');
assert.ok(checkedPositionProjections>=2);
await db.close();
