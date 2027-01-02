import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {createChatHistoryPg} from '../../chatHistoryPg.mjs';
import {createCognitionStorePg} from '../cognitionStorePg.mjs';
import {createPersonalMemoryStore} from '../personalMemoryStore.mjs';
import {createPatternPathStore} from '../patternPathStore.mjs';
import {createSourceGate} from '../sourceGate.mjs';
import {createDerivedSourceValidators} from '../derivedSourceValidators.mjs';
import {createSourceCleanupWorker} from '../sourceCleanupWorker.mjs';
import {prepareDerivedPatternUi} from '../derivedAccountRuntime.mjs';
import {createDerivedWorkerSourceGate} from '../derivedWorkerSourceGate.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=x=>createHash('sha256').update(x).digest('hex');
const A=id(1),B=id(2),C=id(3),D=id(4),db=new PGlite(),S='ef_quiz_account_dev';
const q=(sql,args=[])=>db.query(sql,args),tx=fn=>db.transaction(fn);
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');await q('INSERT INTO ef_quiz_account_dev.account VALUES($1),($2)',[A,B]);
for(const path of ['../../chat-history.postgres.candidate.sql','../cognition-state.candidate.sql','../personal-memory.candidate.sql','../pattern-path.candidate.sql','../cognition-source.candidate.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
const auth=(a)=>({account_id:a});
const authorized=async(t,p)=>[A,B].includes(p)?auth(p):null;
const convStore=createCognitionStorePg({transaction:tx,authorize:async(t,p,c)=> (p===A&&c===C||p===B&&c===D)?{...auth(p),conversation_id:c,permission_epoch:0,allow_create:true}:null,validatePatch:async()=>[],validateResponse:async({providerResult})=>({answer_text:providerResult}),validateControl:async()=>false,
 appendHistoryTx:(t,a,c,p)=>createChatHistoryPg({db:t,transaction:fn=>fn(t)}).append(a,c,p)});
let revisions={};async function turn(a,c,n,user,day,{fail=false}={}){
 let r=await convStore.accept(a,c,{turn_id:id(n),request_id:id(n+100),user_message_id:id(n+200),user_text:user,expected_revision:revisions[a]??0});assert.equal(r.status,'accepted');
 const k={turn_id:id(n),attempt_id:id(n+300),expected_revision:r.revision};assert.equal((await convStore.begin(a,c,{...k,manual_retry:false})).status,'started');
 r=fail?await convStore.fail(a,c,k):await convStore.commit(a,c,{...k,assistant_message_id:id(n+400)},'本地fixture回复：收到。');
 assert.equal(r.status,fail?'failed':'committed');revisions[a]=r.revision;
 // Controlled fictional fixture timestamps, not actual user chronology.
 await q(`UPDATE ${S}.chat_logical_turn SET created_at=$2::timestamptz WHERE account_id=$1 AND turn_id=$3`,[a,day,id(n)]);
 return {account_id:a,conversation_id:c,turn_id:id(n),message_id:id(n+200),span_start:0,span_end:[...user].length,user};
}
const U1=await turn(A,C,11,'2018年评审未通过，后来我先问验收标准。','2027-01-01T06:00:00Z');
const U2=await turn(A,C,12,'2022年新项目不明确，我先做小样、问团队标准。','2027-01-02T06:00:00Z');
const U3=await turn(A,C,13,'我通常工作日有半小时到一小时。','2027-01-02T07:00:00Z');
const F=await turn(A,C,14,'未成功的消息不成为后台证据。','2027-01-02T08:00:00Z',{fail:true});
const UB=await turn(B,D,21,'我在图书馆整理书单。','2027-01-02T06:00:00Z');
const grants=new Set([A+'/memory_extract',A+'/personalize_chat',A+'/mode_path_analysis',B+'/memory_extract',B+'/personalize_chat',B+'/mode_path_analysis']);
const gate=createSourceGate({authorizePurpose:async(t,a,p)=>grants.has(a.account_id+'/'+p),authorizeWithdrawal:async(t,a,c)=>c?.explicit===true});
const reg=(a,u,p)=>tx(t=>gate.register(t,auth(a),u,p));
const S1=await reg(A,U1,'memory_extract'),S2=await reg(A,U2,'mode_path_analysis'),S3=await reg(A,U3,'memory_extract'),SB=await reg(B,UB,'memory_extract');
assert.equal(S1.status,'registered');assert.equal((await reg(A,U1,'mode_path_analysis')).source_ref,S1.source_ref);
assert.equal((await reg(A,F,'memory_extract')).status,'not_found');assert.equal((await reg(A,{...U1,message_id:id(411)},'memory_extract')).status,'not_found');
assert.equal((await reg(B,U1,'memory_extract')).status,'not_found');
console.log('PASS 1 actual EF425 committed turn + existing history source only; failed/assistant/other-account rejected');
const claim=r=>({source_ref:r.source_ref,source_version:r.source_version,quote_hash:r.quote_hash});
assert.equal(await tx(t=>gate.validate(t,auth(A),{...claim(S1),source_version:'invented'},'memory_extract')),null);
assert.equal(await tx(t=>gate.validate(t,auth(A),{...claim(S1),quote_hash:sha('not quote')},'memory_extract')),null);
assert.equal(await tx(t=>gate.validate(t,auth(B),claim(S1),'memory_extract')),null);
console.log('PASS 2 server-owned registry ID/version/hash and owner verified');
const derivedValidators=createDerivedSourceValidators({sourceGate:gate,reviewMemory:async()=>({approved:true,durable:true,memory_key:sha('fictional-resource'),category:'interest_resource',sensitivity:'ordinary'}),reviewIncident:async()=>({approved:true,incident_key:sha('fictional-event'),identity_assessment:'uncertain',temporal_precision:'unknown'})});
const validatedMemory=await tx(t=>derivedValidators.validateMemory(t,auth(A),{...claim(S3),excerpt:U3.user,origin:'externally_verified',value:{literal:'invented'}}));assert.equal(validatedMemory.origin,'user_report');assert.equal(validatedMemory.value.literal,U3.user);assert.equal(await tx(t=>derivedValidators.validateMemory(t,auth(B),{...claim(S3),excerpt:U3.user})),null);
const validatedIncident=await tx(t=>derivedValidators.validateIncident(t,auth(A),{...claim(S1),excerpt:U1.user,event_date:'2018-05-01'}));assert.equal(validatedIncident.source.discussion_date,'2027-01-01');assert.equal(validatedIncident.event_date,null);assert.equal(validatedIncident.identity_assessment,'uncertain');console.log('PASS 2B actual persisted source adapters reject invented content and cross-account read; unknown event date stays unknown');

const allCats=['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background'];
const mem=createPersonalMemoryStore({transaction:tx,authorize:authorized,validateConsent:async(t,a,p)=>p.explicit?p:null,
 validateSource:async(t,a,c)=>{const source=await gate.validate(t,a,c.claim,'memory_extract');return source?{...c,source}:null},
 validateControl:async()=>true,validateJobSources:async(t,a,ids)=> (await t.query(`SELECT count(*)::int n FROM ${S}.chat_logical_turn WHERE account_id=$1 AND turn_id=ANY($2::uuid[]) AND status='committed'`,[a.account_id,ids])).rows[0].n===ids.length,
 checkCurrentSources:(t,a,refs)=>gate.checkBundle(t,a,refs,'personalize_chat')});
let ms={};async function memgrant(a,g,p){const r=await mem.grant(a,{explicit:true,grant_id:g,purpose:p,category_scope:allCats,sensitivity_scope:['ordinary'],consent_source_ref:id(Number(g.slice(-3))+8000)});assert.equal(r.status,'granted');ms[a]={expected_revision:r.revision,permission_epoch:r.permission_epoch}}
const GA=id(1001),PA=id(1002),GB=id(1003),PB=id(1004);
await memgrant(A,GA,'memory_extract');await memgrant(A,PA,'personalize_chat');await memgrant(B,GB,'memory_extract');await memgrant(B,PB,'personalize_chat');
async function save(a,g,n,source,u,field,category){
 const r=await mem.save(a,{grant_id:g,...ms[a]},{memory_id:id(n),memory_key:sha(a+field),category,value:{description:u.user},excerpt:u.user,origin:'user_report',observed_at:'2027-01-02T00:00:00Z',temporal_precision:'day',sensitivity:'ordinary',claim:claim(source)});
 if(r.status==='created')ms[a]={expected_revision:r.revision,permission_epoch:r.permission_epoch};return r;
}
assert.equal((await save(A,GA,500,S1,U1,'work event','life_event')).status,'created');
assert.equal((await save(A,GA,501,S3,U3,'time resource','interest_resource')).status,'created');
assert.equal((await save(B,GB,502,SB,UB,'work','life_event')).status,'created');
assert.equal((await save(B,GB,503,S1,U1,'foreign','life_event')).status,'denied');
const get=(a,g,terms)=>mem.retrieve(a,{grant_id:g,terms,categories:allCats,max_items:2,max_utf8_bytes:1200,...ms[a]});
assert.equal((await get(A,PA,['验收标准'])).items.length,1);assert.equal((await get(B,PB,['验收标准'])).items.length,0);console.log('PASS 3 actual shared original source supports independent memory, cross-account blocked');
const patterns=createPatternPathStore({transaction:tx,authorize:authorized,validateConsent:async()=>true,
 validateJob:async(t,a,i)=>(await t.query(`SELECT count(*)::int n FROM ${S}.chat_logical_turn WHERE account_id=$1 AND turn_id=ANY($2::uuid[]) AND status='committed'`,[a.account_id,i.source_turn_ids])).rows[0].n===i.source_turn_ids.length,
 validateIncident:async(t,a,p)=>{const source=await gate.validate(t,a,p.claim,'mode_path_analysis');if(!source)return null;
 const discussion_date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(source.created_at));
 return {...p,source:{...source,discussion_date}};},
 validatePattern:async(t,a,p)=>p?.fixture_semantic_review===true?p:null,checkTheory:async()=>false,checkSources:(t,a,refs)=>gate.checkBundle(t,a,refs,'mode_path_analysis'),
 validateControl:async()=>false,validateCompletion:async()=>true});
let pstate=await patterns.enable(A,{explicit:true});let ps={expected_revision:pstate.revision,permission_epoch:pstate.permission_epoch};const J=id(1005),P=id(1006);
assert.equal((await patterns.enqueue(A,{...ps,job_id:J,dedup_key:sha('A-job'),from_watermark:0,to_watermark:2,source_turn_ids:[U1.turn_id,U2.turn_id]})).status,'queued');
async function incident(n,source,u,event){
 const r=await patterns.upsertIncident(A,{job_id:J,...ps},{incident_id:id(n),discussion_id:id(n+100),incident_key:sha(A+'incident'+n),event_date:event,temporal_precision:'day',description:u.user,excerpt:u.user,identity_assessment:'independent',claim:claim(source)});
 if(r.revision!==undefined)ps={expected_revision:r.revision,permission_epoch:r.permission_epoch};return r;
}
assert.equal((await incident(600,S1,U1,'2018-05-01')).status,'incident_created');
assert.equal((await incident(601,S2,U2,'2022-04-01')).status,'incident_created');
let p=await patterns.commitPattern(A,{pattern_id:P,job_id:J,...ps},{fixture_semantic_review:true,name:'遇到不清楚的工作标准会先确认',description:'两次自述，候选观察',uncertainty:'不等于全部场景',support:[id(600),id(601)],counter:[],theories:[]});
assert.equal(p.status,'stored');const path=await patterns.path(A,P);assert.equal(path.items.length,2);assert.equal(path.items[0].discussion_date,'2027-01-01');assert.equal(path.items[1].discussion_date,'2027-01-02');assert.equal(path.items[0].event_date,'2018-05-01');
console.log('PASS 4 actual persisted turn sources, database-derived discussion dates → candidate pattern and paths (semantic fixture only)');
// Exact dedicated-role fixture: existing history is SELECT-only, no grant of
// legacy mutation. Actual new read/edit ACL applied to isolated DB, not DEV.
await db.exec(await readFile(new URL('../cognition-enrollment.candidate.sql',import.meta.url),'utf8'));
await db.exec(`CREATE ROLE ef_quiz_account_qa_runtime; CREATE TABLE ${S}.session(account_id uuid,browser_digest text,token_digest text,expires_at timestamptz); CREATE TABLE ${S}.chat_path_fixture_account(account_id uuid,expires_at timestamptz); GRANT USAGE ON SCHEMA ${S} TO ef_quiz_account_qa_runtime; GRANT SELECT ON ${S}.session,${S}.chat_path_fixture_account,${S}.cognition_enrollment,${S}.chat_history_turn,${S}.chat_logical_turn,${S}.cognition_source,${S}.cognition_source_revocation TO ef_quiz_account_qa_runtime; GRANT UPDATE(status) ON ${S}.chat_logical_turn,${S}.cognition_source TO ef_quiz_account_qa_runtime;`);
await q(`INSERT INTO ${S}.session VALUES($1,$2,$3,clock_timestamp()+interval '1 hour'),($4,$5,$6,clock_timestamp()+interval '1 hour')`,[A,sha('browserA'),sha('sessionA'),B,sha('browserB'),sha('sessionB')]);await q(`INSERT INTO ${S}.chat_path_fixture_account VALUES($1,clock_timestamp()+interval '1 hour'),($2,clock_timestamp()+interval '1 hour')`,[A,B]);await q(`INSERT INTO ${S}.cognition_enrollment(account_id,enabled,current_context_enabled,epoch,variant,experiment_id,expires_at,approved_at) VALUES($1,true,true,0,'B','fixture-run',clock_timestamp()+interval '1 hour',clock_timestamp())`,[A]);
await db.exec(await readFile(new URL('../derived-ui-runtime-acl.candidate.sql',import.meta.url),'utf8'));
await db.exec('CREATE ROLE ef_derived_queue_qa; CREATE ROLE ef_derived_dispatch_qa; CREATE ROLE ef_derived_model_reader_qa; CREATE ROLE ef_derived_result_writer_qa');
for(const path of ['../derived-ack.candidate.sql','../derived-queue-acl.candidate.sql','../derived-fictional-scope.candidate.sql','../derived-model-source.candidate.sql','../derived-result-writer.candidate.sql','../derived-pattern-ui-scope.candidate.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
for(const u of [U1,U2]){
 await q("INSERT INTO "+S+".cognition_shown_receipt(account_id,conversation_id,turn_id,permission_epoch) VALUES($1,$2,$3,0)",[A,C,u.turn_id]);
 await q("INSERT INTO "+S+".derived_fictional_scope(account_id,conversation_id,turn_id,user_message_id,experiment_id,purpose,expected_user_sha256,permission_epoch,approval_ref,expires_at) VALUES($1,$2,$3,$4,'fixture-run','mode_path_analysis',$5,0,'local frozen fixture',clock_timestamp()+interval '1 hour')",[A,C,u.turn_id,u.message_id,sha(u.user)]);
}

await q("INSERT INTO "+S+".derived_fictional_scope(account_id,conversation_id,turn_id,user_message_id,experiment_id,purpose,expected_user_sha256,permission_epoch,approval_ref,expires_at) VALUES($1,$2,$3,$4,'fixture-run','memory_extract',$5,0,'local frozen fixture',clock_timestamp()+interval '1 hour')",[A,C,U2.turn_id,U2.message_id,sha(U2.user)]);
const memoryWorkerJob=id(1010);assert.equal((await mem.enqueue(A,{job_id:memoryWorkerJob,grant_id:GA,dedup_key:sha('worker-memory'),source_turn_ids:[U2.turn_id],...ms[A]})).status,'queued');
await q("UPDATE "+S+".memory_job SET state='running' WHERE account_id=$1 AND job_id=$2",[A,memoryWorkerJob]);
const resultGate=createDerivedWorkerSourceGate({enabled:true,environment:'DEV'});
await db.exec('SET ROLE ef_derived_result_writer_qa');
const writerAuth={account_id:A,source_permission_epoch:0,experiment_id:'fixture-run'};
assert.equal((await resultGate.validate(db,writerAuth,claim(S1),'mode_path_analysis')).quote,U1.user);
assert.equal(await resultGate.validate(db,{...writerAuth,account_id:B},claim(S1),'mode_path_analysis'),null);
assert.equal(await resultGate.validate(db,writerAuth,claim(S1),'memory_extract'),null);
const memValidators=createDerivedSourceValidators({sourceGate:resultGate,reviewMemory:async()=>({approved:true,durable:true,category:'life_event',sensitivity:'ordinary',memory_key:sha('worker-real-extract')}),reviewIncident:async()=>null});
const writerMemory=createPersonalMemoryStore({transaction:tx,authorize:async(_t,p)=>p===A?writerAuth:null,validateConsent:async()=>null,validateSource:memValidators.validateMemory,validateControl:async()=>false,validateJobSources:async()=>false,checkCurrentSources:memValidators.checkMemorySources});
const workerStored=await writerMemory.save(A,{grant_id:GA,job_id:memoryWorkerJob,...ms[A]},{...claim(S2),excerpt:U2.user});assert.equal(workerStored.status,'created');ms[A]={expected_revision:workerStored.revision,permission_epoch:workerStored.permission_epoch};

const writerPattern=createPatternPathStore({transaction:tx,authorize:async(_t,p)=>p===A?writerAuth:null,validateConsent:async()=>false,validateJob:async()=>false,validateIncident:async()=>null,validatePattern:async()=>null,checkTheory:async()=>false,checkSources:(t,a,refs)=>resultGate.checkBundle(t,a,refs,'mode_path_analysis'),validateControl:async()=>false,validateCompletion:async()=>true});
assert.equal((await writerPattern.completeJob(A,{job_id:J,expected_revision:p.revision,permission_epoch:p.permission_epoch},{})).status,'succeeded');
let writerAcl=(await q(`SELECT has_any_column_privilege(current_user,'${S}.chat_history_turn','SELECT') raw,has_any_column_privilege(current_user,'${S}.memory_grant','UPDATE') grant_mut,has_column_privilege(current_user,'${S}.pattern_analysis_state','analysis_enabled','UPDATE') opt_in,has_column_privilege(current_user,'${S}.pattern_analysis_state','permission_epoch','UPDATE') epoch,has_column_privilege(current_user,'${S}.personal_pattern','user_named','UPDATE') user_named`)).rows[0];
assert.deepEqual(writerAcl,{raw:false,grant_mut:false,opt_in:false,epoch:false,user_named:false});
await db.exec('RESET ROLE');
const ap=await prepareDerivedPatternUi({enabled:true,environment:'DEV',db,transaction:tx,dispatchExisting:async()=>({http:200,body:{old:true}}),resolveExistingSession:async c=>c==='A'?{browserDigest:sha('browserA'),sessionDigest:sha('sessionA')}:c==='B'?{browserDigest:sha('browserB'),sessionDigest:sha('sessionB')}:null,checkTheory:async()=>false,verifyFictionalSource:async(_t,a,s)=>a.experiment_id==='fixture-run'&&s.conversation_id===C,verifyStorage:async()=>true});
const realUi=(cookie,body)=>ap.dispatch({path:'/ceshi/api/auth/v1/cognition-pattern',method:'POST',headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie},rawBody:JSON.stringify(body)},true);
await db.exec('SET ROLE ef_quiz_account_qa_runtime');const acl=(await q(`SELECT has_any_column_privilege(current_user,'${S}.chat_history_turn','UPDATE') h,has_any_column_privilege(current_user,'${S}.memory_grant','UPDATE') g,has_column_privilege(current_user,'${S}.pattern_analysis_state','analysis_enabled','UPDATE') a,has_column_privilege(current_user,'${S}.personal_pattern','description','UPDATE') d,has_column_privilege(current_user,'${S}.personal_pattern','name','UPDATE') n`)).rows[0];assert.deepEqual(acl,{h:false,g:false,a:false,d:false,n:true});
const memRoleRead=await get(A,PA,['工作日']);assert.equal(memRoleRead.status,'found');assert.equal(memRoleRead.items.length,1);
const accountList=await realUi('A',{operation:'list'});assert.equal(accountList.http,200);assert.equal(accountList.body.items[0].pattern_id,P);const accountPath=await realUi('A',{operation:'detail',pattern_id:P});assert.equal(accountPath.http,200);assert.equal(accountPath.body.items.length,2);assert.equal((await realUi('B',{operation:'list'})).http,404);assert.equal((await realUi('bogus',{operation:'list'})).http,401);assert.equal((await ap.dispatch({path:'/old-existing-route'},true)).body.old,true);
const renamed=await realUi('A',{operation:'rename',pattern_id:P,name:'先确认标准再做',base_pattern_revision:accountPath.body.pattern_revision,expected_revision:accountPath.body.revision,permission_epoch:accountPath.body.permission_epoch});assert.equal(renamed.http,200);assert.equal((await realUi('A',{operation:'list'})).body.items[0].name,'先确认标准再做');
await db.exec('RESET ROLE');
await q("INSERT INTO "+S+".derived_pattern_ui_scope(account_id,source_permission_epoch,experiment_id,enabled,approved_at,expires_at) VALUES($1,0,'fixture-run',true,clock_timestamp(),clock_timestamp()+interval '1 hour')",[A]);
await q("UPDATE "+S+".cognition_enrollment SET enabled=false WHERE account_id=$1",[A]);await q("UPDATE "+S+".chat_path_fixture_account SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[A]);
const independentUi=await prepareDerivedPatternUi({enabled:true,environment:'DEV',db,transaction:tx,dispatchExisting:async()=>({http:200,body:{old:true}}),resolveExistingSession:async c=>c==='A'?{browserDigest:sha('browserA'),sessionDigest:sha('sessionA')}:c==='B'?{browserDigest:sha('browserB'),sessionDigest:sha('sessionB')}:null,checkTheory:async()=>false,verifyFictionalSource:async(_t,a,s)=>a.experiment_id==='fixture-run'&&s.conversation_id===C,verifyStorage:async()=>true,independentUiScope:true,verifyUiScopeStorage:async()=>true});
const liveUi=(cookie,body)=>independentUi.dispatch({path:'/ceshi/api/auth/v1/cognition-pattern',method:'POST',headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie},rawBody:JSON.stringify(body)},true);
await db.exec('SET ROLE ef_quiz_account_qa_runtime');assert.equal((await realUi('A',{operation:'list'})).http,404);assert.equal((await liveUi('A',{operation:'list'})).body.items[0].name,'先确认标准再做');assert.equal((await liveUi('B',{operation:'list'})).http,404);
await db.exec('RESET ROLE');await q("UPDATE "+S+".derived_pattern_ui_scope SET enabled=false WHERE account_id=$1",[A]);await db.exec('SET ROLE ef_quiz_account_qa_runtime');assert.equal((await liveUi('A',{operation:'list'})).http,404);
await db.exec('RESET ROLE');await q("UPDATE "+S+".cognition_enrollment SET enabled=true WHERE account_id=$1",[A]);await q("UPDATE "+S+".chat_path_fixture_account SET expires_at=clock_timestamp()+interval '1 hour' WHERE account_id=$1",[A]);await db.exec('SET ROLE ef_quiz_account_qa_runtime');
console.log('PASS independent mode UI scope remains readable after paid cognition/fixture window closes, expires/revokes separately, user session and other account enforced.');
await db.exec('RESET ROLE');await db.exec('SET ROLE ef_derived_result_writer_qa');
let nameDenied=false;try{await q("UPDATE "+S+".personal_pattern SET name='override' WHERE account_id=$1 AND pattern_id=$2",[A,P]);}catch{nameDenied=true;}assert.equal(nameDenied,true);
await db.exec('RESET ROLE');
await q("UPDATE "+S+".derived_fictional_scope SET revoked_at=clock_timestamp() WHERE account_id=$1 AND turn_id=$2 AND purpose='mode_path_analysis'",[A,U1.turn_id]);
await db.exec('SET ROLE ef_quiz_account_qa_runtime');assert.deepEqual((await realUi('A',{operation:'list'})).body.items,[]);await db.exec('RESET ROLE');
await q("UPDATE "+S+".derived_fictional_scope SET revoked_at=NULL WHERE account_id=$1 AND turn_id=$2 AND purpose='mode_path_analysis'",[A,U1.turn_id]);
console.log('PASS 4B dedicated account role: existing history read-only, memory read and actual authenticated pattern list/date/edit work; unenrolled account denied; worker reader only exact approved source, worker result role cannot opt in, alter epoch or overwrite user name');

const overlap=await reg(A,{...U1,span_start:1,span_end:5},'memory_extract');assert.equal(overlap.status,'registered');
assert.equal((await tx(t=>gate.withdraw(t,auth(A),S1.source_ref,{explicit:true,mode:'suppress'}))).status,'withdrawn');
assert.equal((await reg(A,{...U1,span_start:2,span_end:4},'memory_extract')).status,'denied');
assert.equal(await tx(t=>gate.validate(t,auth(A),claim(overlap),'memory_extract')),null);
assert.equal(await tx(t=>derivedValidators.validateIncident(t,auth(A),{...claim(S1),excerpt:U1.user})),null);
assert.equal((await get(A,PA,['验收标准'])).items.length,0);assert.deepEqual((await patterns.list(A)).items,[]);
assert.equal((await patterns.path(A,P)).status,'not_found');
assert.equal((await get(A,PA,['工作日'])).items.length,1);assert.equal((await get(B,PB,['图书馆'])).items.length,1);
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.chat_history_turn WHERE account_id=$1 AND request_id=$2`,[A,id(111)])).rows[0].n,1);
const cleanupRows=(await q(`SELECT source_ref,target,action,state FROM ${S}.cognition_source_cleanup WHERE account_id=$1`,[A])).rows;
assert.equal(cleanupRows.length,4);assert.ok(cleanupRows.every(x=>x.action==='suppress'&&x.state==='pending'));
assert.equal((await tx(t=>gate.withdraw(t,auth(A),S1.source_ref,{explicit:true,mode:'suppress'}))).pending_jobs,4);
assert.equal((await tx(t=>gate.withdraw(t,auth(B),S1.source_ref,{explicit:true,mode:'delete_derived'}))).status,'not_found');
console.log('PASS 5 shared source revocation immediately blocks overlapping references, memory and pattern; original chat and unrelated records preserved; durable jobs created');
const worker=createSourceCleanupWorker({transaction:tx,authorizeWorker:async(t,p)=>p==='worker-A'?{account_id:A,authorized_cleanup:true}:p==='worker-B'?{account_id:B,authorized_cleanup:true}:null});
assert.equal((await worker(A)).status,'denied');
assert.equal((await worker('worker-B')).status,'empty');
const failedWorker=createSourceCleanupWorker({transaction:work=>tx(t=>work({query:(sql,args)=>{if(sql.startsWith('UPDATE '+S+'.cognition_source_cleanup SET'))throw Error('fixture completion failure');return t.query(sql,args);}})),authorizeWorker:async()=>({account_id:A,authorized_cleanup:true})});
assert.equal((await failedWorker('fixture')).status,'retryable_failure');
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.cognition_source_cleanup WHERE account_id=$1 AND state='pending'`,[A])).rows[0].n,4);
assert.equal((await q(`SELECT status FROM ${S}.personal_memory WHERE account_id=$1 AND memory_id=$2`,[A,id(500)])).rows[0].status,'active');

for(let i=0;i<4;i++)assert.equal((await worker('worker-A')).status,'completed');
assert.equal((await worker('worker-A')).status,'empty');
assert.equal((await q(`SELECT status FROM ${S}.personal_memory WHERE account_id=$1 AND memory_id=$2`,[A,id(500)])).rows[0].status,'suppressed');
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.memory_index WHERE account_id=$1 AND memory_id=$2`,[A,id(500)])).rows[0].n,0);
assert.equal((await q(`SELECT visibility FROM ${S}.personal_pattern WHERE account_id=$1 AND pattern_id=$2`,[A,P])).rows[0].visibility,'hidden');
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.pattern_discussion WHERE account_id=$1 AND source_ref=$2`,[A,S1.source_ref])).rows[0].n,0);
assert.equal((await tx(t=>gate.withdraw(t,auth(A),S1.source_ref,{explicit:true,mode:'delete_derived'}))).status,'withdrawn');
for(let i=0;i<4;i++)assert.equal((await worker('worker-A')).status,'completed');
assert.equal((await worker('worker-A')).status,'empty');
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.personal_memory WHERE account_id=$1 AND memory_id=$2`,[A,id(500)])).rows[0].n,0);
assert.equal((await q(`SELECT count(*)::int n FROM ${S}.chat_history_turn WHERE account_id=$1 AND request_id=$2`,[A,id(111)])).rows[0].n,1);
const ma=await mem.readback(A);ms[A]={expected_revision:ma.revision,permission_epoch:ma.permission_epoch};
assert.equal((await get(A,PA,['工作日'])).items.length,1);assert.equal((await get(B,PB,['图书馆'])).items.length,1);
console.log('PASS 5B durable cleanup actually suppresses and then deletes revoked derived data; original history, unrelated memory, B preserved; idempotent retry');
grants.delete(A+'/personalize_chat');assert.equal((await get(A,PA,['工作日'])).items.length,0);assert.equal((await get(B,PB,['图书馆'])).items.length,1);grants.add(A+'/personalize_chat');console.log('PASS 6 revoked purpose blocks disclosure, unrelated account remains');
await q(`DELETE FROM ${S}.chat_history_turn WHERE account_id=$1 AND request_id=$2`,[A,id(113)]);
assert.equal(await tx(t=>gate.validate(t,auth(A),claim(S3),'memory_extract')),null);assert.equal((await get(A,PA,['工作日'])).items.length,0);
console.log('PASS 7 actual underlying history removed, prior source cannot be used');
await db.close();
