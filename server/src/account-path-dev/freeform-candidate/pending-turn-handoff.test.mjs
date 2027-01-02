import test from 'node:test';
import assert from 'node:assert/strict';
import {composePendingTurnHandoff} from './pending-turn-handoff.mjs';
const id='bc600e1a-36ee-4ce1-8d34-9f714c4568bd';
const scope={owner:'fixture-a',session:'active-a',thread:'bc600e1a-36ee-4ce1-8d34-9f714c4568be'};
const proof={};
const req={scope,verifiedSession:proof,text:'我到家才发现杯子裂了。',history:[],requestId:id};
test('only a current in-flight proof can be resolved by the injected transport',async()=>{
 let live=scope, relay, calls=0, release;
 const blocked=new Promise(resolve=>release=resolve);
 const seen=new Promise(resolve=>{
   relay=composePendingTurnHandoff({enabled:true,environment:'DEV',
     resolveScope:async p=>p===proof?live:null,
     requestFromBudgetOwner:async msg=>{calls++;resolve(msg);await blocked;return {choices:[]};}});
 });
 const running=relay.sendWithSharedBudget(req);
 assert.deepEqual(await seen,{requestId:id});
 assert.equal((await relay.resolvePending(id)).text,req.text);
 assert.deepEqual(await relay.sendWithSharedBudget(req),{choices:[]});
 assert.equal(calls,1);
 live={...scope,session:'other'};
 assert.equal(await relay.resolvePending(id),null);
 release();await running;
 live=scope;assert.equal(await relay.resolvePending(id),null);
});
test('production, invalid history and aborted input do not reach the owner',async()=>{
 const deps={enabled:true,resolveScope:async()=>scope,requestFromBudgetOwner:async()=>assert.fail('no dispatch')};
 assert.equal(composePendingTurnHandoff({...deps,environment:'PROD'}),undefined);
 const relay=composePendingTurnHandoff({...deps,environment:'DEV'});
 const signal=AbortSignal.abort();
 assert.deepEqual(await relay.sendWithSharedBudget({...req,signal}),{choices:[]});
 assert.deepEqual(await relay.sendWithSharedBudget({...req,history:[{role:'system',content:'untrusted'}]}),{choices:[]});
});


test('provider handoff fails closed for selected personal memory without fresh receipt; revocation during owner resolution denies dispatch',async()=>{
 const {buildExperimentalPayload}=await import('./cognition-v02/modelEnvelope.mjs');const memory={ref_id:'M0',excerpt:'我曾学工业设计',kind:'approved_personal_memory',usable:true};
 const plan=buildExperimentalPayload({variant:'B',text:'我学过什么专业？',history:[],context:{revision:3,current_user_ref:'U1',relevant_facts:[],constraints:[]},selectedEvidence:[memory]});
 const payload={scope,verifiedSession:proof,provider_request_id:id,attempt_id:'bc600e1a-36ee-4ce1-8d34-9f714c4568bf',state_revision:3,permission_epoch:1,body:plan.body,body_sha256:plan.body_sha256};
 let relay,calls=0,allowed=true;relay=composePendingTurnHandoff({enabled:true,environment:'DEV',enableCognition:true,resolveScope:async p=>p===proof?scope:null,verifyCognitionPlan:async()=>true,requestFromBudgetOwner:async({requestId})=>{calls++;const pending=await relay.resolvePending(requestId);assert.ok(pending);assert.equal(JSON.stringify(pending).includes('verifyEvidence'),false);allowed=false;assert.equal(await relay.resolvePending(requestId),null);return {choices:[]};}});
 assert.deepEqual(await relay.sendCognitionPlan(payload),{choices:[]});assert.equal(calls,0);
 assert.deepEqual(await relay.sendCognitionPlan({...payload,verifyEvidence:async({evidence})=>allowed&&JSON.stringify(evidence)===JSON.stringify([memory])}),{choices:[]});assert.equal(calls,1);
});
