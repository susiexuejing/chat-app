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

test('provider timing measures full SSE and first text frame; receipt contains no input, output, or account',async()=>{
 const receipts=[];
 const monotonic=[100,135,187];
 const config={enabled:true,environment:'development',owner:'private-owner',approvedUntil:now+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
   verifiedWorstMicroYuan:()=>42,reserve:async()=>true};
 const send=create({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:config.owner,config}),revalidate:async()=>true,
   elapsedNow:()=>monotonic.shift(),
   dispatch:async()=>new Response('data: {"choices":[{"delta":{"role":"assistant"},"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{"content":"很短。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'),
   onProviderTiming:r=>receipts.push(r)});
 assert.equal((await send(input)).choices[0].message.content,'很短。');
 assert.deepEqual(receipts,[{event:'ef403.bailian.request',requestId:input.requestId,outcome:'success',elapsedMs:87,firstSegmentMs:35}]);
 assert.equal(monotonic.length,0);
});

test('provider failure and timeout log one receipt per actual dispatch; no pre-dispatch receipt or retry',async()=>{
 const config={enabled:true,environment:'development',owner:'A',approvedUntil:now+30000,
   dedicatedCredential:'fixture-only',ordinaryCredential:'other-fixture',now:()=>now,
   verifiedWorstMicroYuan:()=>42,reserve:async()=>true};
 const receipts=[];let calls=0;
 const deadline=new AbortController();
 let time=100;
 const common={enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'A',config}),revalidate:async()=>true,
   elapsedNow:()=>time,onProviderTiming:r=>receipts.push(r)};
 const failure=create({...common,dispatch:async()=>{time=165;calls++;throw Error('private raw transport failure');}});
 assert.deepEqual((await failure(input)).choices,[]);
 const timeout=create({...common,providerDeadline:()=>deadline.signal,dispatch:async()=>{
   calls++;
   return new Response(new ReadableStream({start(){setTimeout(()=>{time=415;deadline.abort();},5);}}));
 }});
 time=190;
 assert.deepEqual((await timeout({...input,requestId:'00000000-0000-4000-8000-000000000002'})).choices,[]);
 const denied=create({...common,resolveApproval:async()=>({owner:'A',config:{...config,reserve:async()=>false}}),
   dispatch:async()=>assert.fail('no provider after denial')});
 assert.equal((await denied(input)).accountSendStatus,'limited');
 assert.equal(calls,2);
 assert.deepEqual(receipts.map(({requestId,outcome,elapsedMs,firstSegmentMs})=>[requestId,outcome,elapsedMs,firstSegmentMs]),[
   [input.requestId,'failure',65,null],['00000000-0000-4000-8000-000000000002','timeout',225,null],
 ]);
 assert.ok(receipts.every(r=>Object.keys(r).length===5));
});
