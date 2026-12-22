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

