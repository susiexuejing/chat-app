import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {prepareDerivedWorkerRuntime} from '../prepareDerivedWorkerRuntime.mjs';
import {makeDerivedWorkerAuthority} from '../derivedWorkerAuthority.mjs';
import {createDerivedSyntheticRegistration} from '../derivedSyntheticRegistration.mjs';
import {createDerivedQueueAdmission} from '../derivedQueueAdmission.mjs';import {createDerivedFictionalScope} from '../derivedFictionalScope.mjs';import {createDerivedDispatchClaim} from '../derivedDispatchClaim.mjs';
import {createDerivedModelSources,makeRunningJobResolver} from '../derivedModelSources.mjs';import {createDerivedModelRunner} from '../derivedModelRunner.mjs';import {createDerivedOwnerPlanGate} from '../derivedOwnerPlanGate.mjs';import {createDerivedReviewAuthority} from '../derivedReviewAuthority.mjs';import {createDerivedReviewedCompletion} from '../derivedReviewedCompletion.mjs';import {makeDerivedResultStoreFactory} from '../derivedResultStoreFactory.mjs';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24?await import('../../../../ef399GuardedDispatch.ts'):await (await import('tsx/esm/api')).tsImport('../../../../ef399GuardedDispatch.ts',import.meta.url);
let reservations=0;
const db=new PGlite(),S='ef_quiz_account_dev',id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=x=>createHash('sha256').update(x).digest('hex'),A=id(1),B=id(2),C=id(3),G=id(80);
await db.exec('CREATE SCHEMA '+S+'; CREATE TABLE '+S+'.account(id uuid PRIMARY KEY); CREATE ROLE ef_quiz_account_qa_runtime; CREATE ROLE ef_derived_queue_qa; CREATE ROLE ef_derived_dispatch_qa; CREATE ROLE ef_derived_model_reader_qa; CREATE ROLE ef_derived_result_writer_qa; CREATE ROLE ef_derived_scope_operator_qa');
for(const p of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql','../personal-memory.candidate.sql','../pattern-path.candidate.sql','../derived-ack.candidate.sql','../cognition-source.candidate.sql','../derived-queue-acl.candidate.sql','../derived-fictional-scope.candidate.sql','../derived-dispatch-acl.candidate.sql','../derived-model-source.candidate.sql','../derived-result-writer.candidate.sql','../derived-synthetic-registration.candidate.sql','../derived-worker-permit.candidate.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
await db.query('INSERT INTO '+S+'.account VALUES($1),($2)',[A,B]);await db.query('INSERT INTO '+S+'.chat_context_state(account_id,conversation_id,permission_epoch) VALUES($1,$2,1)',[A,C]);await db.query("INSERT INTO "+S+".chat_history_thread(id,account_id,title) VALUES($1,$2,'虚构QA群')",[C,A]);
async function original(n,quote,day){
 const t=id(n),r=id(n+1),u=id(n+2),at=id(n+3),m=id(n+4),ref=id(n+100),hash=sha(quote);
 await db.query("INSERT INTO "+S+".chat_logical_turn(account_id,conversation_id,turn_id,request_id,user_message_id,user_text,status,accept_revision,created_at) VALUES($1,$2,$3,$4,$5,$6,'accepted',1,$7::timestamptz)",[A,C,t,r,u,quote,day]);
 await db.query("INSERT INTO "+S+".chat_turn_attempt(account_id,conversation_id,turn_id,attempt_id,expected_revision,permission_epoch,status) VALUES($1,$2,$3,$4,1,1,'committed')",[A,C,t,at]);await db.query("UPDATE "+S+".chat_logical_turn SET status='committed',assistant_message_id=$2,assistant_text='本地测试回复',committed_attempt_id=$3,committed_at=now() WHERE turn_id=$1",[t,m,at]);
 await db.query("INSERT INTO "+S+".chat_history_turn(conversation_id,account_id,request_id,user_text,assistant_text) VALUES($1,$2,$3,$4,'本地测试回复')",[C,A,r,quote]);await db.query('INSERT INTO '+S+'.cognition_shown_receipt(account_id,conversation_id,turn_id,permission_epoch) VALUES($1,$2,$3,1)',[A,C,t]);
 return {turn_id:t,conversation_id:C,user_message_id:u,user_sha256:hash,quote};
}
const unrelated=await original(60,'不属于此冻结实验的另一条合成记录。','2026-12-31T00:00:00Z');
const a=await original(40,'以前我做项目先确认验收要求。','2027-01-01T02:00:00Z'),repeat=await original(10,'补充一下，我刚才说的是同一个项目，不是第二次。','2027-01-02T02:00:00Z'),b=await original(20,'上次组织家庭活动我先问清参与人数。','2027-01-02T03:00:00Z');
await db.query('INSERT INTO '+S+'.memory_account_state(account_id) VALUES($1)',[A]);await db.query("INSERT INTO "+S+".memory_grant(account_id,grant_id,purpose,category_scope,sensitivity_scope,consent_source_ref,status,permission_epoch) VALUES($1,$2,'memory_extract',ARRAY['life_event'],ARRAY['ordinary'],$3,'active',0)",[A,G,id(81)]);await db.query('INSERT INTO '+S+'.pattern_analysis_state(account_id,analysis_enabled) VALUES($1,true)',[A]);
const roleTx=role=>f=>db.transaction(async t=>{await t.exec('SET LOCAL ROLE '+role);return f(t);});
const expiration=Date.now()+3600000;
const approved=new Map([a,repeat,b].map(s=>[s.turn_id,{approved:true,account_id:A,conversation_id:C,turn_id:s.turn_id,user_message_id:s.user_message_id,user_sha256:s.user_sha256,experiment_id:'frozen-qa',permission_epoch:1,purposes:['memory_extract','mode_path_analysis'],approval_ref:'frozen isolated test',expires_at_ms:expiration}]));
const reg=createDerivedSyntheticRegistration({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_scope_operator_qa'),authorizeManifest:async(_tx,p,t)=>p==='operator'?approved.get(t.turn_id):null,verifyStorage:async()=>true});
assert.equal((await reg('other',{turn_id:a.turn_id,conversation_id:C})).status,'denied');
const ap=approved.get(a.turn_id);approved.set(a.turn_id,{...ap,user_sha256:sha('wrong text')});assert.equal((await reg('operator',{turn_id:a.turn_id,conversation_id:C})).status,'denied');approved.set(a.turn_id,ap);
for(const s of [a,repeat,b]){
 const t={turn_id:s.turn_id,conversation_id:C},r=await reg('operator',t);assert.equal(r.status,'registered');s.source_ref=r.source_ref;
 assert.deepEqual(await reg('operator',t),{status:'already_registered',source_ref:r.source_ref});
}

await db.query("INSERT INTO "+S+".derived_worker_permit(account_id,experiment_id,source_permission_epoch,purposes,enabled,approved_at,expires_at) VALUES($1,'frozen-qa',1,ARRAY['memory_extract','mode_path_analysis'],true,clock_timestamp(),clock_timestamp()+interval '1 hour')",[A]);
const serviceProof=Object.freeze({}),authority=makeDerivedWorkerAuthority({enabled:true,environment:'DEV',serviceProof,configuredAccount:A,configuredExperiment:'frozen-qa',configuredSourceEpoch:1});
const scope=createDerivedFictionalScope({enabled:true,environment:'DEV'}),authWorker=authority.authorizeWorker;
const wrongExperiment=makeDerivedWorkerAuthority({enabled:true,environment:'DEV',serviceProof,configuredAccount:A,configuredExperiment:'other-experiment',configuredSourceEpoch:1});assert.equal(await roleTx('ef_derived_dispatch_qa')(tx=>wrongExperiment.authorizeWorker(tx,serviceProof,'memory_extract')),null);

const queue=createDerivedQueueAdmission({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_queue_qa'),authorize:authority.authorizeQueue,authorizeSource:async(tx,a,p,s)=>a.purposes.includes(p)&&await scope(tx,a,p,s),verifyStorage:async()=>true,minNewTurns:3});
assert.equal((await queue(serviceProof,{turn_id:unrelated.turn_id,conversation_id:C})).memory.status,'skipped');
const q1=await queue(serviceProof,{turn_id:a.turn_id,conversation_id:C});assert.equal((await queue(serviceProof,{turn_id:repeat.turn_id,conversation_id:C})).pattern.status,'skipped');const q2=await queue(serviceProof,{turn_id:b.turn_id,conversation_id:C});assert.equal(q1.memory.status,'queued');assert.equal(q2.pattern.status,'queued');
const claimer=createDerivedDispatchClaim({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_dispatch_qa'),authorizeWorker:authWorker,verifyStorage:async()=>true});
const resolver=makeRunningJobResolver({authorizeWorker:authWorker});
const modelSources=createDerivedModelSources({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_model_reader_qa'),resolveRunningJob:resolver,verifyStorage:async()=>true});
const reviewEvidence=async({candidate,plan})=>{
  // Independent predeclared fixture judgment exercises the actual authorization
  // pipeline; it is not a provider result or proof of general semantic quality.
  if(candidate.kind==='memory_candidate'&&candidate.source_ref===a.source_ref&&candidate.quote===a.quote)return {approved:true,account_id:A,kind:candidate.kind,memory:{source_ref:a.source_ref,durable:true,category:'life_event',sensitivity:'ordinary',memory_key:sha('work-episode')}};
  if(candidate.kind==='pattern_candidate'&&candidate.support.length===2&&candidate.support.includes(a.source_ref)&&candidate.support.includes(b.source_ref))return {approved:true,account_id:A,kind:candidate.kind,pattern_supported:true,theory_support_verified:true,incidents:[a,repeat,b].map(s=>({source_ref:s.source_ref,incident_key:sha(s===repeat?a.quote:s.quote),identity_assessment:s===repeat?'same_event':'independent',event_date:null,temporal_precision:'unknown'}))};
  return null;
 };
const reviewer=createDerivedReviewAuthority({enabled:true,environment:'DEV',authorizeCurrent:async(tx,p,j,owner)=>owner===A&&!!await resolver(tx,p,j.job_id,j.purpose),reviewEvidence});
const resultFactory=makeDerivedResultStoreFactory({enabled:true,environment:'DEV',authorizeWriter:authority.authorizeWriter,checkVerifiedTheory:async()=>false});
const complete=createDerivedReviewedCompletion({enabled:true,environment:'DEV',transaction:roleTx('ef_derived_result_writer_qa'),resolveReview:reviewer.resolve,makeStores:resultFactory});
let calls=0;const paidJobs=new Set();
async function fakeApprovedTransport(payload){
 // The real owner protocol and stream reader execute, but the provider
 // transport is a deterministic LOCAL fixture; never call the real endpoint.
 const bound={provider_request_id:payload.provider_request_id,owner:A,job_id:payload.claimed.job_id,purpose:payload.claimed.purpose,base_revision:payload.claimed.base_revision,permission_epoch:payload.claimed.permission_epoch,body:payload.plan.body,body_sha256:payload.plan.body_sha256};
 const gate=createDerivedOwnerPlanGate({enabled:true,environment:'DEV',isVerifiedPrivatePeer:async p=>p==='local-worker',resolveRunningPlan:async()=>await payload.verify()?bound:null,
 resolveApproval:async()=>({owner:A,job_id:bound.job_id,purpose:bound.purpose,config:{owner:A,enabled:true,environment:'development',approvedUntil:Date.now()+10000,now:Date.now,dedicatedCredential:'local-fixture',ordinaryCredential:'other-local-fixture',verifiedWorstMicroYuan:()=>100,reserve:async()=>{reservations++;return true;}},backgroundCognitionApproved:true,approvedModel:'qwen3.6-plus',approvedOutputCap:500}),reserveJobOnce:async x=>paidJobs.has(x.job_id)?false:(paidJobs.add(x.job_id),true),guardedDispatch,
 dispatchProvider:async(_url,init)=>{calls++;const j=JSON.parse(init.body),sources=JSON.parse(j.messages[1].content).sources;assert.ok(sources.every(s=>!s.source_ref));if(bound.purpose==='mode_path_analysis')assert.deepEqual(sources.map(s=>s.quote),[a.quote,repeat.quote,b.quote]);const candidate=bound.purpose==='memory_extract'?{kind:'memory_candidate',source:'U1',quote:a.quote,category:'life_event',sensitivity:'ordinary'}:{kind:'pattern_candidate',name:'先确认需求再行动',description:'两种场景中的候选观察',uncertainty:'其他场景可能不同',incidents:sources.map(s=>({source:s.ref,quote:s.quote,event_date:null,identity:s.quote===repeat.quote?'same_event':'independent'})),support:sources.filter(s=>s.quote!==repeat.quote).map(s=>s.ref),counter:[],theories:[]};
 const sse='data: '+JSON.stringify({id:'local-fixture',model:'qwen3.6-plus',choices:[{delta:{content:JSON.stringify(candidate)},finish_reason:null}]})+'\ndata: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\ndata: [DONE]\n';
 return new Response(sse);}
 });
 return gate('local-worker',{provider_request_id:payload.provider_request_id});
}
const runner=createDerivedModelRunner({enabled:true,environment:'DEV',claim:claimer,modelSources,authorizeDispatch:async()=>({approved:true}),sendApproved:fakeApprovedTransport,reviewCandidate:reviewer.review,completeReviewed:complete});
assert.equal((await runner('other',{job_id:q1.memory.job_id,purpose:'memory_extract'})).status,'not_claimed');
let ready=false;
const names=['queue','dispatch','reader','writer'],roles=['ef_derived_queue_qa','ef_derived_dispatch_qa','ef_derived_model_reader_qa','ef_derived_result_writer_qa'];
const pools=Object.fromEntries(names.map(n=>[n,{query:(s,p)=>db.query(s,p)}]));
const roleTransactions=Object.fromEntries(names.map((n,i)=>[n,roleTx(roles[i])])),roleReadiness=Object.fromEntries(names.map(n=>[n,async()=>true]));
const runtime=await prepareDerivedWorkerRuntime({enabled:true,environment:'DEV',pools,roleTransactions,roleReadiness,configuredAccount:A,configuredExperiment:'frozen-qa',configuredSourceEpoch:1,minNewTurns:3,maxJobsPerTick:2,
 approveJob:async j=>j.job_id===q1.memory.job_id||j.job_id===q2.pattern.job_id,reviewEvidence,checkVerifiedTheory:async()=>false,
 connectBudgetHandoff:async({resolveWorkerScope})=>({verifyReady:async()=>ready,sendApproved:async call=>{assert.equal((await resolveWorkerScope(call.proof,call.claimed)).account_id,A);return fakeApprovedTransport(call);}})});
assert.equal(runtime.ready,true);assert.equal((await prepareDerivedWorkerRuntime({enabled:true,environment:'PROD'})).ready,false);
const dry=await runtime.tick();assert.equal(dry.status,'owner_not_ready');assert.equal(dry.scanned,3);assert.equal(calls,0);
ready=true;const tick=await runtime.tick();assert.equal(tick.status,'complete');assert.deepEqual(tick.outcomes,[{purpose:'memory_extract',status:'stored'},{purpose:'mode_path_analysis',status:'stored'}]);
const laterClaim=await claimer(serviceProof,{job_id:q2.memory.job_id,purpose:'memory_extract'});assert.equal(laterClaim.status,'claimed');assert.equal(laterClaim.base_revision,1);assert.equal((await claimer(serviceProof,{job_id:q2.memory.job_id,purpose:'memory_extract'})).status,'not_queued');
assert.equal((await runner(serviceProof,{job_id:q2.pattern.job_id,purpose:'mode_path_analysis'})).status,'not_claimed');assert.equal(calls,2);assert.equal(reservations,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_memory WHERE account_id=$1',[A])).rows[0].n,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_pattern WHERE account_id=$1',[A])).rows[0].n,1);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.pattern_discussion WHERE account_id=$1',[A])).rows[0].n,3);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.pattern_incident WHERE account_id=$1',[A])).rows[0].n,2);
assert.equal((await db.query('SELECT count(*)::int n FROM '+S+'.personal_pattern WHERE account_id=$1',[B])).rows[0].n,0);

// Separately authorized, actual database-backed cross-conversation lookup.
// Use the previously stored real DB memory, not an injected excerpt. No new provider.
const {createPersonalMemoryReadRuntime,resolveLiteralRecallAttention}=await import('../personalMemoryReadRuntime.mjs');
for(const name of ['cognition-enrollment.candidate.sql','cognition-runtime-acl.candidate.sql','derived-ui-runtime-acl.candidate.sql'])await db.exec(await readFile(new URL('../'+name,import.meta.url),'utf8'));
await db.exec('GRANT USAGE ON SCHEMA '+S+' TO ef_quiz_account_qa_runtime; GRANT SELECT ON '+S+'.chat_history_turn TO ef_quiz_account_qa_runtime');
// Same-day ordering regression: deliberately reverse random discussion UUIDs
// for the two same-date rows. Account UI must use the verified source position.
await db.query('UPDATE '+S+'.pattern_discussion SET discussion_id=$1 WHERE account_id=$2 AND turn_id=$3',[id(900),A,repeat.turn_id]);
await db.query('UPDATE '+S+'.pattern_discussion SET discussion_id=$1 WHERE account_id=$2 AND turn_id=$3',[id(800),A,b.turn_id]);
const {createPatternPathStore:makeOrderStore}=await import('../patternPathStore.mjs');
const {createSourceGate:makeOrderGate}=await import('../sourceGate.mjs');
const pathNo=async()=>null,pathDeny=async()=>false;
const uiAuth={account_id:A,experiment_id:'frozen-qa',permission_epoch:1};
const uiSourceGate=makeOrderGate({authorizePurpose:(t,x,p,y)=>scope(t,x,p,y),authorizeWithdrawal:pathDeny});
const pathStore=makeOrderStore({transaction:roleTx('ef_quiz_account_qa_runtime'),authorize:async(_t,proof)=>proof==='path-owner'?uiAuth:null,orderByVerifiedDiscussionPosition:true,validateConsent:pathDeny,validateJob:pathDeny,validateIncident:pathNo,validatePattern:pathNo,checkTheory:pathDeny,checkSources:(t,x,refs)=>uiSourceGate.checkBundle(t,x,refs,'mode_path_analysis'),validateControl:pathDeny,validateCompletion:pathDeny});
const savedPatternId=(await db.query('SELECT pattern_id FROM '+S+'.personal_pattern WHERE account_id=$1',[A])).rows[0].pattern_id;
const orderedPath=await pathStore.path('path-owner',savedPatternId);assert.equal(orderedPath.status,'ready');
assert.deepEqual(orderedPath.items.map(x=>x.excerpt),[a.quote,repeat.quote,b.quote]);assert.equal(orderedPath.items[1].discussion_date,orderedPath.items[2].discussion_date);
assert.equal((await pathStore.path('other-owner',savedPatternId)).status,'denied');
console.log('PASS same-day path chronology uses approved source position, not random UUIDs, under actual account role.');


const recallConversation=id(300),recallTurn=id(301),recallAttempt=id(302),recallProof={conversation:recallConversation},wrongProof={conversation:recallConversation};
const recallText='你还记得我以前做项目时先确认什么吗？';
await db.query('INSERT INTO '+S+'.chat_context_state(account_id,conversation_id,permission_epoch,revision) VALUES($1,$2,7,1)',[A,recallConversation]);
await db.query("INSERT INTO "+S+".chat_logical_turn(account_id,conversation_id,turn_id,request_id,user_message_id,user_text,status,accept_revision) VALUES($1,$2,$3,$4,$5,$6,'accepted',1)",[A,recallConversation,recallTurn,id(303),id(304),recallText]);
await db.query("INSERT INTO "+S+".chat_turn_attempt(account_id,conversation_id,turn_id,attempt_id,expected_revision,permission_epoch,status) VALUES($1,$2,$3,$4,1,7,'running')",[A,recallConversation,recallTurn,recallAttempt]);
await db.query('UPDATE '+S+'.chat_context_state SET active_turn_id=$3 WHERE account_id=$1 AND conversation_id=$2',[A,recallConversation,recallTurn]);
const current={conversation_id:recallConversation,turn_id:recallTurn,attempt_id:recallAttempt,base_revision:1};
const accountScope={owner:A,thread:recallConversation,session:'local-session'};
const runtimeRead=createPersonalMemoryReadRuntime({enabled:true,environment:'DEV',db,transaction:roleTx('ef_quiz_account_qa_runtime'),verifyStorage:async()=>true,resolveRegistry:async p=>p===recallProof?accountScope:null,enrollment:{authorize:async(_t,p,c)=>p===recallProof&&c===recallConversation?{account_id:A,permission_epoch:7}:null,resolveExperiment:async p=>p===recallProof?{account_id:A,epoch:7}:null,verifyPendingPlan:async(p,s,i)=>p===recallProof&&s===accountScope&&i.attempt_id===recallAttempt&&i.state_revision===1&&i.permission_epoch===7}});
assert.equal(resolveLiteralRecallAttention({text:'今天吃了一碗面，很香。'}),null);const attention=resolveLiteralRecallAttention({text:recallText});assert.ok(attention.terms.includes('项目'));const args={proof:recallProof,turn:current,attention};
assert.equal((await runtimeRead.retrieval.prepare(args)).status,'no_memory'); // extract grant is not use permission
const pgrant=id(305);await db.query("INSERT INTO "+S+".memory_grant(account_id,grant_id,purpose,category_scope,sensitivity_scope,source_scope,consent_source_ref,status,permission_epoch,expires_at) VALUES($1,$2,'personalize_chat',ARRAY['life_event'],ARRAY['ordinary'],ARRAY[$3]::uuid[],$4,'active',0,clock_timestamp()+interval '1 hour')",[A,pgrant,a.source_ref,id(306)]);await db.query('UPDATE '+S+'.memory_account_state SET personalization_enabled=true WHERE account_id=$1',[A]);
assert.equal((await runtimeRead.retrieval.prepare(args)).status,'no_memory'); // no approved personalization source
const apRead=approved.get(a.turn_id);approved.set(a.turn_id,{...apRead,purposes:['personalize_chat'],approval_ref:'separate explicit synthetic retrieval scope'});assert.equal((await reg('operator',{turn_id:a.turn_id,conversation_id:C})).status,'already_registered');approved.set(a.turn_id,apRead);
const actual=await runtimeRead.retrieval.prepare(args);assert.equal(actual.status,'selected');assert.deepEqual(actual.evidence,[{ref_id:'M0',excerpt:a.quote,kind:'approved_personal_memory',usable:true}]);assert.equal(await runtimeRead.retrieval.verify({...args,receipt:actual.receipt,evidence:actual.evidence}),true);assert.equal((await runtimeRead.retrieval.prepare({...args,proof:wrongProof})).status,'no_memory');assert.equal((await runtimeRead.retrieval.prepare({...args,attention:{purpose:'personalize_chat',relevant:true,terms:['伪造的词']}})).status,'no_memory');
await db.query("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='personalize_chat'",[A,a.turn_id]);assert.equal(await runtimeRead.retrieval.verify({...args,receipt:actual.receipt,evidence:actual.evidence}),false);assert.equal((await runtimeRead.retrieval.prepare(args)).status,'no_memory');assert.equal(calls,2);assert.equal(reservations,2);
console.log('PASS actual role-backed cross-conversation memory: prior source epoch independent of current turn; extract grant insufficient; separate read grant + source scope + literal current recall; wrong proof, unrelated attention and revoked source denied; zero additional provider calls.');
await db.query("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='memory_extract'",[A,a.turn_id]);assert.equal((await reg('operator',{turn_id:a.turn_id,conversation_id:C})).status,'denied');
await db.query("UPDATE "+S+".derived_worker_permit SET enabled=false WHERE account_id=$1 AND experiment_id='frozen-qa'",[A]);assert.equal(await roleTx('ef_derived_dispatch_qa')(tx=>authority.authorizeWorker(tx,serviceProof,'memory_extract')),null);
console.log('PASS actual isolated PG scheduled worker flow (approved-only scan excludes unrelated original; owner-not-ready makes zero calls): shown original -> manifest-protected source registration -> exact scope -> queue -> single claim -> restricted read -> actual owner budget guard and local transport fixture -> independent semantic fixture -> actual memory + pattern and three dated discussions of only two independent events, chronological provider source order persisted under separate roles; cross-account and replay denied. Real provider NOT RUN.');
await db.close();
