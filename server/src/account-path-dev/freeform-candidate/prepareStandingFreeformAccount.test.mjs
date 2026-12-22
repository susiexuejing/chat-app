import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareStandingFreeformAccount as prepare} from './prepareStandingFreeformAccount.mjs';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24
  ? await import('../../ef399GuardedDispatch.ts')
  : await (await import('tsx/esm/api')).tsImport('../../ef399GuardedDispatch.ts',import.meta.url);
const now=Date.parse('2026-12-20T06:20Z');
const id='00000000-0000-4000-8000-000000000001';
const session={active:true};
const scope={owner:'A',thread:'chat-a',session:'session-a'};
function setup({approved='A',allow=true}={}){
 const events=[];
 const config={enabled:true,environment:'development',owner:approved,approvedUntil:now+30000,
  dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
  verifiedWorstMicroYuan:()=>42,reserve:async({requestId})=>{events.push(['budget',requestId]);return allow;}};
 const deps={enabled:true,environment:'DEV',resolveScope:async s=>s===session?scope:null,
   resolveApproval:async()=>({owner:approved,config}),guardedDispatch,
   transaction:async()=>assert.fail('no consent'),onUsage:()=>{},
   dispatch:async()=>{events.push(['mock-network']);return new Response('data: {"choices":[{"delta":{"content":"在呢。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');}};
 return {deps,events};
}
test('composed account and actual existing guard make one budget reservation, one mocked request',async()=>{
 const {deps,events}=setup();
 const {accountTurn}=prepare(deps);
 assert.equal((await accountTurn(session,{requestId:id,text:'今天有点累',consent:false})).reply,'在呢。');
 assert.deepEqual(events,[['budget',id],['mock-network']]);
});
test('no different-account approval, missing runtime scope, disabled environment, or budget fallback',async()=>{
 const different=setup({approved:'B'});
 assert.equal((await prepare(different.deps).accountTurn(session,{requestId:id,text:'今天有点累',consent:false})).status,'try-again');
 assert.deepEqual(different.events,[]);
 assert.equal(prepare({...different.deps,environment:'PROD'}),undefined);
 assert.equal(prepare({...different.deps,resolveScope:undefined}),undefined);
 const denied=setup({allow:false});
 assert.equal((await prepare(denied.deps).accountTurn(session,{requestId:id,text:'今天有点累',consent:false})).status,'limited');
 assert.deepEqual(denied.events,[['budget',id]]);
});
test('switching thread after reading history stops before the shared reserve and provider',async()=>{
 const {deps,events}=setup();let reads=0;
 const account=prepare({...deps,resolveScope:async()=>++reads<4?scope:{...scope,thread:'other-chat'}});
 assert.equal((await account.accountTurn(session,{requestId:id,text:'今天有点累',consent:false})).status,'try-again');
 assert.equal(reads,4);assert.deepEqual(events,[]);
});
test('new login during final pre-network recheck never sends old conversation context',async()=>{
 const {deps,events}=setup();let reads=0;
 const account=prepare({...deps,resolveScope:async()=>++reads<6?scope:{...scope,session:'new-login'}});
 assert.equal((await account.accountTurn(session,{requestId:id,text:'今天有点累',consent:false})).status,'try-again');
 assert.equal(reads,6);assert.deepEqual(events,[['budget',id]]);
});
