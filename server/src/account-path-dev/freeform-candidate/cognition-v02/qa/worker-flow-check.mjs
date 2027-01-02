import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {createDerivedSyntheticRegistration} from '../derivedSyntheticRegistration.mjs';
import {createDerivedQueueAdmission} from '../derivedQueueAdmission.mjs';import {createDerivedFictionalScope} from '../derivedFictionalScope.mjs';import {createDerivedDispatchClaim} from '../derivedDispatchClaim.mjs';
import {createDerivedModelSources,makeRunningJobResolver} from '../derivedModelSources.mjs';import {createDerivedModelRunner} from '../derivedModelRunner.mjs';import {createDerivedOwnerPlanGate} from '../derivedOwnerPlanGate.mjs';import {createDerivedReviewAuthority} from '../derivedReviewAuthority.mjs';import {createDerivedReviewedCompletion} from '../derivedReviewedCompletion.mjs';import {makeDerivedResultStoreFactory} from '../derivedResultStoreFactory.mjs';
const db=new PGlite(),S='ef_quiz_account_dev',id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=x=>createHash('sha256').update(x).digest('hex'),A=id(1),B=id(2),C=id(3),G=id(80);
await db.exec('CREATE SCHEMA '+S+'; CREATE TABLE '+S+'.account(id uuid PRIMARY KEY); CREATE ROLE ef_quiz_account_qa_runtime; CREATE ROLE ef_derived_queue_qa; CREATE ROLE ef_derived_dispatch_qa; CREATE ROLE ef_derived_model_reader_qa; CREATE ROLE ef_derived_result_writer_qa; CREATE ROLE ef_derived_scope_operator_qa');
for(const p of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql','../personal-memory.candidate.sql','../pattern-path.candidate.sql','../derived-ack.candidate.sql','../cognition-source.candidate.sql','../derived-queue-acl.candidate.sql','../derived-fictional-scope.candidate.sql','../derived-dispatch-acl.candidate.sql','../derived-model-source.candidate.sql','../derived-result-writer.candidate.sql','../derived-synthetic-registration.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
await db.query('INSERT INTO '+S+'.account VALUES($1),($2)',[A,B]);await db.query('INSERT INTO '+S+'.chat_context_state(account_id,conversation_id,permission_epoch) VALUES($1,$2,1)',[A,C]);await db.query("INSERT INTO "+S+".chat_history_thread(id,account_id,title) VALUES($1,$2,'虚构QA群')",[C,A]);
async function original(n,quote,day){
 const t=id(n),r=id(n+1),u=id(n+2),at=id(n+3),m=id(n+4),ref=id(n+100),hash=sha(quote);
 await db.query("INSERT INTO "+S+".chat_logical_turn(account_id,conversation_id,turn_id,request_id,user_message_id,user_text,status,accept_revision,created_at) VALUES($1,$2,$3,$4,$5,$6,'accepted',1,$7::timestamptz)",[A,C,t,r,u,quote,day]);
 await db.query("INSERT INTO "+S+".chat_turn_attempt(account_id,conversation_id,turn_id,attempt_id,expected_revision,permission_epoch,status) VALUES($1,$2,$3,$4,1,1,'committed')",[A,C,t,at]);await db.query("UPDATE "+S+".chat_logical_turn SET status='committed',assistant_message_id=$2,assistant_text='本地测试回复',committed_attempt_id=$3,committed_at=now() WHERE turn_id=$1",[t,m,at]);
 await db.query("INSERT INTO "+S+".chat_history_turn(conversation_id,account_id,request_id,user_text,assistant_text) VALUES($1,$2,$3,$4,'本地测试回复')",[C,A,r,quote]);await db.query('INSERT INTO '+S+'.cognition_shown_receipt(account_id,conversation_id,turn_id,permission_epoch) VALUES($1,$2,$3,1)',[A,C,t]);
 return {turn_id:t,conversation_id:C,user_message_id:u,user_sha256:hash,quote};
}
const a=await original(10,'以前我做项目先确认验收要求。','2027-01-01T02:00:00Z'),b=await original(20,'上次组织家庭活动我先问清参与人数。','2027-01-02T03:00:00Z');
await db.query('INSERT INTO '+S+'.memory_account_state(account_id) VALUES($1)',[A]);await db.query("INSERT INTO "+S+".memory_grant(account_id,grant_id,purpose,category_scope,sensitivity_scope,consent_source_ref,status,permission_epoch) VALUES($1,$2,'memory_extract',ARRAY['life_event'],ARRAY['ordinary'],$3,'active',0)",[A,G,id(81)]);await db.query('INSERT INTO '+S+'.pattern_analysis_state(account_id,analysis_enabled) VALUES($1,true)',[A]);
const roleTx=role=>f=>db.transaction(async t=>{await t.exec('SET LOCAL ROLE '+role);return f(t);});
const expiration=Date.now()+3600000;
const approved=new Map([a,b].map(s=>[s.turn_id,{approved:true,account_id:A,conversation_id:C,turn_id:s.turn_id,user_message_id:s.user_message_id,user_sha256:s.user_sha256,permission_epoch:1,purposes:['memory_extract','mode_path_analysis'],approval_ref:'frozen isolated test',expires_at_ms:expiration}]));
const reg=createDerivedSyntheticRegistration({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_scope_operator_qa'),authorizeManifest:async(_tx,p,t)=>p==='operator'?approved.get(t.turn_id):null,verifyStorage:async()=>true});
assert.equal((await reg('other',{turn_id:a.turn_id,conversation_id:C})).status,'denied');
const ap=approved.get(a.turn_id);approved.set(a.turn_id,{...ap,user_sha256:sha('wrong text')});assert.equal((await reg('operator',{turn_id:a.turn_id,conversation_id:C})).status,'denied');approved.set(a.turn_id,ap);
for(const s of [a,b]){
 const t={turn_id:s.turn_id,conversation_id:C},r=await reg('operator',t);assert.equal(r.status,'registered');s.source_ref=r.source_ref;
 assert.deepEqual(await reg('operator',t),{status:'already_registered',source_ref:r.source_ref});
}

const scope=createDerivedFictionalScope({enabled:true,environment:'DEV'}),authWorker=async(_tx,p)=>p==='worker-A'?{account_id:A,permission_epoch:1,source_permission_epoch:1}:null;
const queue=createDerivedQueueAdmission({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_queue_qa'),authorize:async(_tx,p,c)=>p==='worker-A'&&c===C?{account_id:A,conversation_id:C,permission_epoch:1}:null,authorizeSource:scope,verifyStorage:async()=>true,minNewTurns:2});
const q1=await queue('worker-A',{turn_id:a.turn_id,conversation_id:C}),q2=await queue('worker-A',{turn_id:b.turn_id,conversation_id:C});assert.equal(q1.memory.status,'queued');assert.equal(q2.pattern.status,'queued');
const claimer=createDerivedDispatchClaim({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_dispatch_qa'),authorizeWorker:authWorker,verifyStorage:async()=>true});
const resolver=makeRunningJobResolver({authorizeWorker:authWorker});
const modelSources=createDerivedModelSources({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_model_reader_qa'),resolveRunningJob:resolver,verifyStorage:async()=>true});
const reviewer=createDerivedReviewAuthority({enabled:true,environment:'DEV',authorizeCurrent:async(tx,p,j,owner)=>owner===A&&!!await resolver(tx,p,j.job_id,j.purpose),
 reviewEvidence:async({candidate,plan})=>{
  // Independent predeclared fixture judgment exercises the actual authorization
  // pipeline; it is not a provider result or proof of general semantic quality.
  if(candidate.kind==='memory_candidate'&&candidate.source_ref===a.source_ref&&candidate.quote===a.quote)return {approved:true,account_id:A,kind:candidate.kind,memory:{source_ref:a.source_ref,durable:true,category:'life_event',sensitivity:'ordinary',memory_key:sha('work-episode')}};
  if(candidate.kind==='pattern_candidate'&&candidate.support.length===2&&candidate.support.includes(a.source_ref)&&candidate.support.includes(b.source_ref))return {approved:true,account_id:A,kind:candidate.kind,pattern_supported:true,theory_support_verified:true,incidents:[a,b].map(s=>({source_ref:s.source_ref,incident_key:sha(s.quote),identity_assessment:'independent',event_date:null,temporal_precision:'unknown'}))};
  return null;
 }});
const resultFactory=makeDerivedResultStoreFactory({enabled:true,environment:'DEV',authorizeWriter:authWorker,checkVerifiedTheory:async()=>false});
const complete=createDerivedReviewedCompletion({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_result_writer_qa'),resolveReview:reviewer.resolve,makeStores:resultFactory});
let calls=0;
async function fakeApprovedTransport(payload){
 // The real owner protocol and stream reader execute, but the provider
 // transport is a deterministic LOCAL fixture; never call the real endpoint.
 const bound={provider_request_id:payload.provider_request_id,owner:A,job_id:payload.claimed.job_id,purpose:payload.claimed.purpose,base_revision:payload.claimed.base_revision,permission_epoch:payload.claimed.permission_epoch,body:payload.plan.body,body_sha256:payload.plan.body_sha256};
 const gate=createDerivedOwnerPlanGate({enabled:true,environment:'DEV',isVerifiedPrivatePeer:async p=>p==='local-worker',resolveRunningPlan:async()=>await payload.verify()?bound:null,
 resolveApproval:async()=>({owner:A,job_id:bound.job_id,purpose:bound.purpose,config:{owner:A,approvedUntil:1234},backgroundCognitionApproved:true,approvedModel:'qwen3.6-plus',approvedOutputCap:500}),guardedDispatch:async(_m,url,body,_c,send)=>send(url,{body}),
 dispatchProvider:async(_url,init)=>{calls++;const j=JSON.parse(init.body),sources=JSON.parse(j.messages[1].content).sources;assert.ok(sources.every(s=>!s.source_ref));const candidate=bound.purpose==='memory_extract'?{kind:'memory_candidate',source:'U1',quote:a.quote,category:'life_event',sensitivity:'ordinary'}:{kind:'pattern_candidate',name:'先确认需求再行动',description:'两种场景中的候选观察',uncertainty:'其他场景可能不同',incidents:sources.map(s=>({source:s.ref,quote:s.quote,event_date:null,identity:'independent'})),support:sources.map(s=>s.ref),counter:[],theories:[]};
 const sse='data: '+JSON.stringify({id:'local-fixture',model:'qwen3.6-plus',choices:[{delta:{content:JSON.stringify(candidate)},finish_reason:null}]})+'\ndata: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\ndata: [DONE]\n';
 return new Response(sse);}
 });
 return gate('local-worker',{provider_request_id:payload.provider_request_id});
}
const runner=createDerivedModelRunner({enabled:true,environment:'DEV',claim:claimer,modelSources,authorizeDispatch:async()=>({approved:true}),sendApproved:fakeApprovedTransport,reviewCandidate:reviewer.review,completeReviewed:complete});
assert.equal((await runner('other',{job_id:q1.memory.job_id,purpose:'memory_extract'})).status,'not_claimed');
assert.equal((await runner('worker-A',{job_id:q1.memory.job_id,purpose:'memory_extract'})).status,'stored');
assert.equal((await runner('worker-A',{job_id:q2.pattern.job_id,purpose:'mode_path_analysis'})).status,'stored');
assert.equal((await runner('worker-A',{job_id:q2.pattern.job_id,purpose:'mode_path_analysis'})).status,'not_claimed');assert.equal(calls,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_memory WHERE account_id=$1',[A])).rows[0].n,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_pattern WHERE account_id=$1',[A])).rows[0].n,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.pattern_discussion WHERE account_id=$1',[A])).rows[0].n,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_pattern WHERE account_id=$1',[B])).rows[0].n,0);
await db.query("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='memory_extract'",[A,a.turn_id]);assert.equal((await reg('operator',{turn_id:a.turn_id,conversation_id:C})).status,'denied');
console.log('PASS actual isolated PG full worker flow: shown original -> manifest-protected source registration -> exact scope -> queue -> single claim -> restricted read -> owner gate local transport fixture -> independent semantic fixture -> actual memory + pattern and two dated discussions persisted under separate roles; cross-account and replay denied. Real provider NOT RUN.');
await db.close();
