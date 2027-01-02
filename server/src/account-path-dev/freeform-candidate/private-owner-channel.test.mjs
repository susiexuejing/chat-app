import test from 'node:test';
import assert from 'node:assert/strict';
import {Duplex} from 'node:stream';
import {createBudgetOwnerChannel,makeAccountBudgetHandoff,probePrivateBudgetOwner} from './private-owner-channel.mjs';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24
 ? await import('../../ef399GuardedDispatch.ts')
 : await (await import('tsx/esm/api')).tsImport('../../ef399GuardedDispatch.ts',import.meta.url);
const scope={owner:'fixture-a',session:'live-s',thread:'bc600e1a-36ee-4ce1-8d34-9f714c4568be'};
const input={scope,verifiedSession:Object.freeze({marker:1}),text:'我到家才发现杯子裂了。',history:[],requestId:'bc600e1a-36ee-4ce1-8d34-9f714c4568bd'};

test('paired private stream carries one current turn through the actual budget guard; rejected peer never reserves',async()=>{
 const now=Date.now(),calls=[];
 let allowed=true,ready=false;
 const accountPeers=new WeakSet(),ownerPeers=new WeakSet();
 const config={enabled:true,environment:'development',owner:scope.owner,approvedUntil:now+30000,now:()=>now,
   dedicatedCredential:'socket-fixture-only',ordinaryCredential:'different-fixture',
   verifiedWorstMicroYuan:()=>50,reserve:async r=>{calls.push(['reserve',r.requestId]);return true;}};
 const owner=createBudgetOwnerChannel({enabled:true,environment:'DEV',
   verifyAccountPeer:async x=>allowed&&accountPeers.has(x),guardedDispatch,verifyReady:async()=>ready,
   resolveApproval:async (o,s)=>o===scope.owner&&s===scope.session?{owner:o,config}:null,
   dispatchProvider:async(_,init)=>{
     assert.equal(JSON.parse(init.body).messages.at(-1).content,input.text);
     calls.push(['provider']);
     return new Response('data: {"choices":[{"delta":{"content":"我在。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
   },
 });
   const link={
     connectOwner:async()=>{
       function port(other){
         return new Duplex({read(){},write(data,_enc,done){
           const next=other(); if(!next?.destroyed)next?.push(Buffer.from(data));done();
         },final(done){other()?.push(null);done();},destroy(error,done){
           const next=other();if(!next?.destroyed)next?.push(null);done(error);
         }});
       }
       let incoming,outgoing;
       incoming={socket:port(()=>outgoing?.socket)};
       outgoing={socket:port(()=>incoming?.socket)};
       accountPeers.add(incoming);ownerPeers.add(outgoing);void owner(incoming);
       return outgoing;
     },
     verifyOwnerPeer:async x=>ownerPeers.has(x),
   };
   assert.equal(await probePrivateBudgetOwner(link),false);
   ready=true;
   assert.equal(await probePrivateBudgetOwner(link),true);
   assert.equal(calls.length,0);
   const account=makeAccountBudgetHandoff({enabled:true,environment:'DEV',...link})
     ({resolveScope:async p=>p===input.verifiedSession?scope:null});
   const out=await account(input);
   assert.equal(out.choices[0].message.content,'我在。');
   assert.deepEqual(calls,[['reserve',input.requestId],['provider']]);
   allowed=false;
   assert.equal(await probePrivateBudgetOwner(link),false);
   const blocked=await account({...input,requestId:'bc600e1a-36ee-4ce1-8d34-9f714c4568bf'});
   assert.deepEqual(blocked,{choices:[]});
   assert.equal(calls.length,2);
 });


test('opt-in cognition private channel uses the SAME real owner guard, old path stays usable; flags and versions fail closed',async()=>{
 const {buildExperimentalPayload}=await import('./cognition-v02/modelEnvelope.mjs');
 const expId='bc600e1a-36ee-4ce1-8d34-9f714c4568b1',attemptId='bc600e1a-36ee-4ce1-8d34-9f714c4568b2';
 const plan=buildExperimentalPayload({variant:'B',text:input.text,history:[],context:{revision:2,current_user_ref:'U1',relevant_facts:[],constraints:[]}});
 const now=Date.now(),calls=[];let expReady=false,live=true,approval=true;
 const accountPeers=new WeakSet(),ownerPeers=new WeakSet();
 const config={enabled:true,environment:'development',owner:scope.owner,approvedUntil:now+30000,now:()=>now,dedicatedCredential:'socket-fixture-only',ordinaryCredential:'different-fixture',
 verifiedWorstMicroYuan:()=>50,reserve:async r=>{calls.push(['reserve',r.requestId]);return true;}};
 const owner=createBudgetOwnerChannel({enabled:true,environment:'DEV',enableCognition:true,verifyCognitionReady:async()=>expReady,
   verifyAccountPeer:async x=>accountPeers.has(x),guardedDispatch,verifyReady:async()=>true,
   resolveApproval:async(o,s)=>o===scope.owner&&s===scope.session?{owner:o,config}:null,
   resolveCognitionApproval:async(o,s)=>o===scope.owner&&s===scope.session&&approval?{owner:o,config,experimentalCognitionApproved:true,approvedModel:'qwen3.6-plus',approvedOutputCap:500}:null,
   dispatchProvider:async(_,init)=>{
     const parsed=JSON.parse(init.body);assert.equal(parsed.messages.at(-1).content,input.text);
     calls.push(['provider',parsed.max_tokens]);
     const content=parsed.max_tokens===500?'{"kind":"answer","answer_text":"我在。","answer_source_refs":[],"state_patch_proposal":null}':'我在。';
     return new Response('data: '+JSON.stringify({id:'fixture-actual-provider-id',model:'qwen3.6-plus',choices:[{delta:{content},finish_reason:'stop'}]})+'\ndata: [DONE]\n');
   }});
 const link={connectOwner:async()=>{
   function port(other){return new Duplex({read(){},write(data,_enc,done){const n=other();if(!n?.destroyed)n?.push(Buffer.from(data));done();},final(done){other()?.push(null);done();},destroy(error,done){const n=other();if(!n?.destroyed)n?.push(null);done(error);}});}
   let incoming,outgoing;incoming={socket:port(()=>outgoing?.socket)};outgoing={socket:port(()=>incoming?.socket)};accountPeers.add(incoming);ownerPeers.add(outgoing);void owner(incoming);return outgoing;
 },verifyOwnerPeer:async x=>ownerPeers.has(x)};
 assert.equal(await probePrivateBudgetOwner(link),true);assert.equal(await probePrivateBudgetOwner({...link,cognition:true}),false);
 const old=makeAccountBudgetHandoff({enabled:true,environment:'DEV',...link})({resolveScope:async()=>scope});
 assert.equal(old.sendCognitionPlan,undefined);
 const account=makeAccountBudgetHandoff({enabled:true,environment:'DEV',enableCognition:true,verifyCognitionPlan:async(_p,_s,t)=>live&&t.state_revision===2&&t.permission_epoch===1&&t.body_sha256===plan.body_sha256,...link})({resolveScope:async p=>p===input.verifiedSession?scope:null});
 const payload={verifiedSession:input.verifiedSession,scope,provider_request_id:expId,attempt_id:attemptId,state_revision:2,permission_epoch:1,body:plan.body,body_sha256:plan.body_sha256};
 assert.deepEqual((await account.sendCognitionPlan(payload)).choices,[]);assert.equal(calls.length,0);
 expReady=true;assert.equal(await probePrivateBudgetOwner({...link,cognition:true}),true);
 let r=await account.sendCognitionPlan(payload);assert.equal(r.model,'qwen3.6-plus');assert.equal(r.id,'fixture-actual-provider-id');assert.ok(r.choices[0].message.content.includes('kind'));
 assert.deepEqual(calls,[['reserve',expId],['provider',500]]);
 r=await account(input);assert.equal(r.choices[0].message.content,'我在。');assert.deepEqual(calls.slice(2),[['reserve',input.requestId],['provider',160]]);
 live=false;assert.deepEqual((await account.sendCognitionPlan({...payload,provider_request_id:'bc600e1a-36ee-4ce1-8d34-9f714c4568b3'})).choices,[]);assert.equal(calls.length,4);
 live=true;approval=false;assert.deepEqual((await account.sendCognitionPlan({...payload,provider_request_id:'bc600e1a-36ee-4ce1-8d34-9f714c4568b4'})).choices,[]);assert.equal(calls.length,4);
});
