import test from 'node:test';import assert from 'node:assert/strict';
import {createExperimentalOwnerPlanGate} from './ownerPlanGate.mjs';import {buildExperimentalPayload} from './modelEnvelope.mjs';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),rid=uid(1);
const plan=buildExperimentalPayload({variant:'B',text:'虚构用户',history:[],context:{revision:1,current_user_ref:'U1',relevant_facts:[],constraints:[]}});
const pending={...plan,provider_request_id:rid,owner:'A',session:'sessionA',conversation_id:uid(2),attempt_id:uid(3),state_revision:1,permission_epoch:1};
const sse='data: '+JSON.stringify({choices:[{delta:{content:'{"kind":"answer","answer_text":"你好","answer_source_refs":[],"state_patch_proposal":null}'},finish_reason:null}]})+'\ndata: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\ndata: [DONE]\n';
function setup({approve=true,mutate=false,limited=false}={}){
 let reads=0,sends=0,guards=0;
 const gate=createExperimentalOwnerPlanGate({enabled:true,environment:'DEV',isVerifiedPrivatePeer:async p=>p==='private',
 resolvePendingPlan:async()=>{reads++;return mutate&&reads>1?{...pending,state_revision:2}:pending},
 resolveApproval:async()=>({owner:'A',config:{owner:'A',approvedUntil:123},experimentalCognitionApproved:approve,approvedModel:'qwen3.6-plus',approvedOutputCap:500}),
 guardedDispatch:async(meta,url,body,config,dispatch)=>{guards++;assert.equal(meta.requestId,rid);assert.ok(url.startsWith('https://dashscope.aliyuncs.com'));assert.equal(body,pending.body);assert.equal(config.experimentalCognitionJson,true);return limited?'budget_denied':dispatch(url,{body})},
 dispatchProvider:async()=>{sends++;return new Response(sse,{status:200});}});
 return {gate,counts:()=>({sends,guards})};
}
test('verified private plan and experiment authorization only; existing guard invoked once',async()=>{const q=setup();const r=await q.gate('private',{provider_request_id:rid});assert.equal(r.choices[0].finish_reason,'stop');assert.deepEqual(q.counts(),{sends:1,guards:1});});
test('unverified peer or missing experiment approval cannot reach existing guard',async()=>{const a=setup(),b=setup({approve:false});assert.deepEqual((await a.gate('web',{provider_request_id:rid})).choices,[]);assert.deepEqual((await b.gate('private',{provider_request_id:rid})).choices,[]);assert.equal(a.counts().guards,0);assert.equal(b.counts().guards,0);});
test('changed plan/revision and unexpected raw client payload are blocked',async()=>{const a=setup({mutate:true}),b=setup();assert.deepEqual((await a.gate('private',{provider_request_id:rid})).choices,[]);assert.deepEqual((await b.gate('private',{provider_request_id:rid,body:'client'})).choices,[]);assert.equal(a.counts().guards,0);assert.equal(b.counts().guards,0);});
test('budget denial does not send or replay; production off',async()=>{const q=setup({limited:true});assert.equal((await q.gate('private',{provider_request_id:rid})).accountSendStatus,'limited');assert.deepEqual(q.counts(),{guards:1,sends:0});assert.deepEqual((await createExperimentalOwnerPlanGate({enabled:true,environment:'PROD'})('private',{provider_request_id:rid})).choices,[]);});
test('actual stream metadata kept only if supplied and same across frames',async()=>{
 const {readExperimentalReplyStream}=await import('./experimentalReplyStream.mjs');
 function frame(v){return 'data: '+JSON.stringify(v)+'\n';}
 const body=frame({id:'actual-fixture-id',model:'qwen3.6-plus',choices:[{delta:{content:'答'},finish_reason:null}]})+
 frame({id:'actual-fixture-id',model:'qwen3.6-plus',choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}})+'data: [DONE]\n';
 const good=await readExperimentalReplyStream(new Response(body));assert.equal(good.model,'qwen3.6-plus');assert.equal(good.id,'actual-fixture-id');
 const bad=await readExperimentalReplyStream(new Response(body.replace('model":"qwen3.6-plus","choices":[{"delta":{}','model":"another","choices":[{"delta":{}')));assert.deepEqual(bad.choices,[]);
});
