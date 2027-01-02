import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {createPatternPathStore} from '../patternPathStore.mjs';
import {createPatternUiBoundary} from '../patternUiBoundary.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=x=>createHash('sha256').update(x).digest('hex');
const A=id(1),B=id(2),P=id(30),J=id(40);const states={},owners=new Map(),sourceLive=new Set();
const db=new PGlite();await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');await db.query('INSERT INTO ef_quiz_account_dev.account VALUES($1),($2)',[A,B]);await db.exec(await readFile(new URL('../pattern-path.candidate.sql',import.meta.url),'utf8'));
function example(a,n,key,quote,eventDate,discussed,identity='independent'){
 const source={account_id:a,role:'user',source_ref:id(n+1000),conversation_id:id(n+2000),turn_id:id(n+3000),message_id:id(n+4000),source_version:'v1',quote,quote_hash:sha(quote),discussion_date:discussed};
 owners.set(source.turn_id,a);owners.set(source.source_ref,a);sourceLive.add(source.source_ref);
 return {incident_id:id(n),incident_key:sha(a+'/'+key),discussion_id:id(n+5000),description:quote,excerpt:quote,event_date:eventDate,temporal_precision:eventDate?'day':'unknown',identity_assessment:identity,source};
}
const I1=example(A,101,'2018review','2018年一次设计评审被退回，我后来先问验收标准。','2018-05-01','2027-01-01');
const I1again=example(A,102,'2018review','我今天又提到2018年那次设计评审被退回。','2018-05-01','2027-01-02','same_event');
const I2=example(A,103,'2022sample','2022年新项目不明确，我先做小样并问团队标准。','2022-04-01','2027-01-02');
const uncertain=example(A,104,'maybe-same','好像还有另外一次，我不确定是不是同一件事。',null,'2027-01-02','uncertain');
const I3=example(B,201,'library','我在图书馆活动中整理了新书单。',null,'2027-01-02');
const I4=example(B,202,'new-books','另一次我组织了读书会，提前整理阅读材料。',null,'2027-01-02');
const UIA=Object.freeze({account:A}),UIB=Object.freeze({account:B});
const store=createPatternPathStore({transaction:fn=>db.transaction(fn),authorize:async(tx,proof)=>[A,B].includes(proof)?{account_id:proof}:proof===UIA||proof===UIB?{account_id:proof.account,fixture_ui:true}:null,
 validateConsent:async(tx,auth,c)=>c?.explicit===true,
 validateJob:async(tx,auth,i)=>i.source_turn_ids.every(x=>owners.get(x)===auth.account_id),
 validateIncident:async(tx,auth,c)=>c?.source?.account_id===auth.account_id&&owners.get(c.source.source_ref)===auth.account_id?c:null,
 validatePattern:async(tx,auth,c)=>c?.fixture_verified===true?c:null,
 checkTheory:async(tx,t)=>t.theory_id==='APPRAISE-001'&&t.version==='v1.0'&&t.source_ref==='fixture-reviewed-ref'&&t.rationale==='fixture support for appraisal only',
 checkSources:async(tx,auth,refs)=>refs.every(x=>owners.get(x.source_ref)===auth.account_id&&sourceLive.has(x.source_ref)&&x.source_version==='v1'&&x.quote_hash.length===64),
 validateControl:async(tx,auth,i)=>i?.explicit===true||auth.fixture_ui===true&&['rename','accept','reject','withdraw'].includes(i?.action),
 validateCompletion:async(tx,auth,j,r)=>r?.done===true&&Array.isArray(r.ids)&&r.ids.length===j.source_turn_ids.length&&r.ids.every(x=>j.source_turn_ids.includes(x))});
const track=(a,r)=>{if(r.revision!==undefined)states[a]={expected_revision:r.revision,permission_epoch:r.permission_epoch,watermark:r.watermark};return r};
assert.equal((await store.list(A)).status,'denied');assert.equal((await store.enable(A,{explicit:false})).status,'denied');track(A,await store.enable(A,{explicit:true}));track(B,await store.enable(B,{explicit:true}));console.log('PASS 1 only explicitly authorized account analysis');
const turns=[I1,I1again,I2,uncertain].map(x=>x.source.turn_id);
assert.equal((await store.enqueue(A,{job_id:J,dedup_key:sha('mixed'),source_turn_ids:[I3.source.turn_id],from_watermark:0,to_watermark:1,...states[A]})).status,'denied');
assert.equal((await store.enqueue(A,{job_id:J,dedup_key:sha('jobA'),source_turn_ids:turns,from_watermark:0,to_watermark:4,...states[A]})).status,'queued');
console.log('PASS 2 account-scoped job, unauthorized source rejected');
const put=async c=>track(A,await store.upsertIncident(A,{job_id:J,...states[A]},c));
assert.equal((await put(I1)).status,'incident_created');assert.equal((await put(I1again)).status,'discussion_added');assert.equal((await put(I1again)).status,'already_recorded');
assert.equal((await db.query('SELECT count(*)::int n FROM ef_quiz_account_dev.pattern_incident WHERE account_id=$1',[A])).rows[0].n,1);
const mk=(support,theories=[])=>({fixture_verified:true,name:'遇到标准不清时先确认再行动',description:'两次不同工作场景均先确认标准，仍需观察',uncertainty:'只是用户自述的候选线索，非诊断',support,counter:[],theories});
const commit=async c=>track(A,await store.commitPattern(A,{job_id:J,pattern_id:P,...states[A]},c));
assert.equal((await commit(mk([I1.incident_id]))).status,'insufficient_independent_evidence');assert.equal((await commit({fixture_verified:true,kind:'none'})).status,'no_pattern');console.log('PASS 3 same incident repeated two dates counts once; single incident cannot generate pattern');
assert.equal((await put(uncertain)).status,'needs_review');assert.equal((await commit(mk([I1.incident_id,uncertain.incident_id]))).status,'invalid_evidence');
assert.equal((await put(I2)).status,'incident_created');console.log('PASS 4 uncertain independent-event identity excluded from supports');
assert.equal((await commit(mk([I1.incident_id,I2.incident_id],[{theory_id:'EF-QA-UNKNOWN-777',version:'v1.0',source_ref:'fake',rationale:'guess'}]))).status,'invalid_theory');
assert.equal((await commit(mk([I1.incident_id,I2.incident_id],[{theory_id:'APPRAISE-001',version:'v1.0',source_ref:'fixture-reviewed-ref',rationale:'unsupported clinical diagnosis'}]))).status,'invalid_theory');
console.log('PASS 5 unknown ID and known ID unsupported rationale independently rejected');
let r=await commit(mk([I1.incident_id,I2.incident_id],[{theory_id:'APPRAISE-001',version:'v1.0',source_ref:'fixture-reviewed-ref',rationale:'fixture support for appraisal only'}]));assert.equal(r.status,'stored');assert.equal(r.independent_support,2);
let list=await store.list(A);assert.equal(list.items.length,1);assert.equal(list.items[0].independent_count,2);
let path=await store.path(A,P);assert.equal(path.items.length,3);assert.equal(path.items[0].discussion_date,'2027-01-01');assert.equal(path.items[0].event_date,'2018-05-01');
assert.equal((await store.path(B,P)).status,'not_found');assert.deepEqual((await store.list(B)).items,[]);
console.log('PASS 6 2 independent incidents, 3 chronological discussion paths; source date and event date distinct; B isolated');
const boundary=createPatternUiBoundary({enabled:true,environment:'DEV',resolveExistingSession:async cookie=>cookie==='A'?UIA:cookie==='B'?UIB:null,authorizePatternSurface:async p=>p===UIA||p===UIB,store});
const ui=(account,body)=>boundary({method:'POST',url:'/ceshi/api/auth/v1/cognition-pattern',headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie:account},rawBody:JSON.stringify(body)},true);
let ul=await ui('A',{operation:'list'});assert.equal(ul.body.items[0].discussion_count,3);assert.equal(ul.body.items[0].independent_count,2);assert.equal(ul.body.items[0].account_id,undefined);let ud=await ui('A',{operation:'detail',pattern_id:P});assert.equal(ud.body.items.length,3);assert.equal(ud.body.items[0].event_date,'2018-05-01');assert.equal((await ui('B',{operation:'detail',pattern_id:P})).http,404);assert.deepEqual((await ui('B',{operation:'list'})).body.items,[]);console.log('PASS 6B real database UI boundary list/detail with distinct paths and source ownership');

sourceLive.delete(I2.source.source_ref);assert.deepEqual((await store.list(A)).items,[]);assert.equal((await store.path(A,P)).status,'not_found');sourceLive.add(I2.source.source_ref);console.log('PASS 7 actual source becomes invalid: candidate no longer displayed');
r=await store.completeJob(A,{job_id:J,...states[A]},{done:false,ids:[]});assert.equal(r.status,'failed');assert.equal(r.watermark,0);
assert.equal((await store.retryJob(A,{job_id:J,...states[A]})).status,'queued');
r=track(A,await store.completeJob(A,{job_id:J,...states[A]},{done:true,ids:turns}));assert.equal(r.watermark,4);console.log('PASS 8 failed job does not advance watermark; explicit retry success advances only contiguous range');
const editPayload={operation:'rename',pattern_id:P,name:'我喜欢先弄清楚再做',base_pattern_revision:1,expected_revision:states[A].expected_revision,permission_epoch:states[A].permission_epoch};let ur=await ui('A',editPayload);assert.equal(ur.http,200);r=track(A,ur.body);assert.equal(r.status,'updated');assert.equal((await ui('A',editPayload)).http,409);assert.equal((await ui('A',{operation:'list'})).body.items[0].name,'我喜欢先弄清楚再做');console.log('PASS 8B real UI edit persistence and stale conflict through account boundary');
r=track(A,await store.edit(A,{pattern_id:P,action:'accept',base_pattern_revision:2,explicit:true,...states[A]}));assert.equal(r.status,'updated');list=await store.list(A);assert.equal(list.items[0].name,'我喜欢先弄清楚再做');assert.equal(list.items[0].evidence_state,'preliminary');assert.equal(list.items[0].user_state,'accepted');console.log('PASS 9 user edit/accept does not increase evidence maturity');
const old={...states[A]};
r=track(A,await store.withdrawSource(A,{source_ref:I2.source.source_ref,explicit:true,...states[A]}));assert.equal(r.status,'withdrawn');assert.equal(r.preserved_history,true);assert.deepEqual((await store.list(A)).items,[]);assert.equal((await store.path(A,P)).status,'not_found');
assert.equal((await db.query('SELECT count(*)::int n FROM ef_quiz_account_dev.pattern_discussion WHERE account_id=$1 AND source_ref=$2',[A,I2.source.source_ref])).rows[0].n,0);
assert.equal((await store.commitPattern(A,{job_id:J,pattern_id:P,...old},mk([I1.incident_id,I2.incident_id]))).status,'stale');
console.log('PASS 10 withdraw original source removes derived row, hides dependent pattern, stale job cannot resurrect');
const BJ=id(41),BP=id(31);
assert.equal((await store.enqueue(B,{job_id:BJ,dedup_key:sha('jobB'),source_turn_ids:[I3.source.turn_id,I4.source.turn_id],from_watermark:0,to_watermark:2,...states[B]})).status,'queued');
for(const c of [I3,I4])assert.equal(track(B,await store.upsertIncident(B,{job_id:BJ,...states[B]},c)).status,'incident_created');
assert.equal(track(B,await store.commitPattern(B,{job_id:BJ,pattern_id:BP,...states[B]},{fixture_verified:true,name:'喜欢提前准备阅读材料',description:'两次图书馆活动均有相关准备',uncertainty:'候选观察，无诊断',support:[I3.incident_id,I4.incident_id],counter:[],theories:[]})).status,'stored');
r=track(A,await store.stopAnalysis(A,{explicit:true,...states[A]}));assert.equal(r.status,'stopped');
assert.deepEqual((await store.list(A)).items,[]);assert.equal((await store.list(B)).items[0].pattern_id,BP);
assert.equal((await store.path(B,BP)).items.length,2);assert.equal((await store.enable(A,{explicit:true})).status,'regrant_requires_review');
console.log('PASS 11 A stops analysis, B positive own pattern remains; no automatic reactivation');
await db.close();
