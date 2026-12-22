import test from 'node:test';
import assert from 'node:assert/strict';
import {createStandingGuardedBailian as create} from './standingGuardedBailian.mjs';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24
  ? await import('../../ef399GuardedDispatch.ts')
  : await (await import('tsx/esm/api')).tsImport('../../ef399GuardedDispatch.ts',import.meta.url);
const now=Date.parse('2026-12-20T03:20Z');
const session={valid:true};
const input={verifiedSession:session,requestId:'00000000-0000-4000-8000-000000000001',history:[],text:'今天有点累'};
test('actual shared guard reserves first; false admission causes no network',async()=>{
 const seen=[];
 const config={enabled:true,environment:'development',owner:'A',approvedUntil:now+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
   verifiedWorstMicroYuan:()=>42,reserve:async x=>{seen.push(x);return false;}};
 const send=create({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'A',config}),
   revalidate:async()=>assert.fail('revalidation ran without reserve'),dispatch:async()=>assert.fail('provider called')});
 assert.equal((await send(input)).accountSendStatus,'limited');
 assert.deepEqual(seen,[{day:'2026-12-20',requestId:input.requestId,worstMicroYuan:42}]);
});
test('guarded response path rechecks session, then accepts only its verified provider stream',async()=>{
 const calls=[];
 const config={enabled:true,environment:'development',owner:'A',approvedUntil:now+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
   verifiedWorstMicroYuan:()=>42,reserve:async()=>{calls.push('reserve');return true;}};
 const send=create({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'A',config}),
   revalidate:async (s,o)=>{assert.equal(s,session);assert.equal(o,'A');calls.push('session');return true;},
   dispatch:async (_,init)=>{calls.push('provider');assert.equal(JSON.parse(init.body).stream,true);
     return new Response('data: {"choices":[{"delta":{"content":"嗯。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
   }});
 assert.equal((await send(input)).choices[0].message.content,'嗯。');
 assert.deepEqual(calls,['reserve','session','provider']);
});
test('the network call is blocked if session recheck crosses the Beijing day boundary',async()=>{
 let time=Date.parse('2026-12-20T15:59:59Z');let reserves=0;
 const config={enabled:true,environment:'development',owner:'A',approvedUntil:time+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>time,
   verifiedWorstMicroYuan:()=>42,reserve:async()=>{reserves++;return true;}};
 const send=create({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'A',config}),
   revalidate:async()=>{time+=2000;return true;},dispatch:async()=>assert.fail('network crossed budget day')});
 assert.deepEqual(await send(input),{choices:[]});
 assert.equal(reserves,1);
});

test('long Unicode context drops oldest entire shown pairs before the existing guard',async()=>{
 const calls=[];
 const config={enabled:true,environment:'development',owner:'A',approvedUntil:now+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
   verifiedWorstMicroYuan:()=>42,reserve:async()=>{calls.push('reserve');return true;}};
 const pair=(p)=>[{role:'user',content:p.repeat(1050)},{role:'assistant',content:'𠮷'.repeat(600)}];
 const newest=pair('后');
 const send=create({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'A',config}),
   revalidate:async()=>true,dispatch:async(_,init)=>{
     calls.push('provider');assert.ok(Buffer.byteLength(init.body,'utf8')<=8192);
     const body=JSON.parse(init.body);assert.deepEqual(body.messages.slice(1),[...newest,{role:'user',content:'现在好多了。'}]);
     return new Response('data: {"choices":[{"delta":{"content":"我在。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
   }});
 assert.equal((await send({...input,text:'现在好多了。',history:[...pair('前'),...newest]})).choices[0].message.content,'我在。');
 assert.deepEqual(calls,['reserve','provider']);
});
