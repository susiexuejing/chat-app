import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import client from '../../../../client/features/account-freeform-candidate/accountFreeformClient.js';
import {composeThreadScopedAccount} from './composeThreadScopedAccount.mjs';
import {createDevPathTransport} from './overlay/pathTransport.mjs';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24
  ? await import('../../ef399GuardedDispatch.ts')
  : await (await import('tsx/esm/api')).tsImport('../../ef399GuardedDispatch.ts',import.meta.url);
const origin='https://dev.douhaoyu.cn';
test('client + existing path + server-issued thread + real guard with fake provider',async()=>{
 const owner='00000000-0000-4000-8000-000000000001';
 const auth={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
 const shots=[];let reservations=0;
 const reply='  嗯。\n';
 const now=Date.parse('2026-12-21T07:05:00Z');
 const composition=composeThreadScopedAccount({enabled:true,environment:'DEV',
  db:{query:async(_,values)=>({rows:values[0]===auth.browserDigest&&values[1]===auth.sessionDigest?[{id:owner}]:[]})},
  transaction:async()=>assert.fail('capture off'),onUsage:()=>{},now:()=>now,guardedDispatch,
  resolveApproval:async()=>({owner,config:{owner,enabled:true,environment:'development',now:()=>now,approvedUntil:now+30000,dedicatedCredential:'fixture-only',ordinaryCredential:'unused',verifiedWorstMicroYuan:()=>100,reserve:async()=>{reservations++;return true;}}}),
  dispatch:async(_url,opt)=>{shots.push(JSON.parse(opt.body).messages.slice(1));return new Response('data: '+JSON.stringify({choices:[{delta:{content:reply},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');},
 });
 const transport=createDevPathTransport({enabled:true,enableAccountTurn:true,
   resolveExistingSession:async cookie=>cookie==='fixture-A'?auth:null,authorizeFixtureAccount:async()=>true,
   store:{listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>{},unlinkObservation:async()=>{}},...composition,
 });
 const c=client.createAccountFreeformClient({enabled:true,environment:'DEV',origin,threadAware:true,request:async(url,opt)=>{
  const r=await transport({method:opt.method,url,headers:{host:'dev.douhaoyu.cn',origin,cookie:'fixture-A', 'content-type':'application/json'},rawBody:opt.body,signal:opt.signal},true);
  return {ok:r.http===200,status:r.http,json:async()=>r.body};
 }});
 const send=async text=>c({text,requestId:randomUUID(),consent:false},new AbortController().signal);
 assert.equal((await send('还没准备好')).status,'not-current');
 assert.equal(await c.startConversation(),true);assert.equal(reservations,0);
 const first=await send('下班路上买牛奶');assert.equal(first.reply,reply);
 assert.equal(await c.acknowledgeShown(first.requestId),true);
 assert.equal((await send('别买错了，要无糖')).status,'complete');
 assert.deepEqual(shots[1].map(r=>r.content),['下班路上买牛奶',reply,'别买错了，要无糖']);
 assert.equal(await c.startConversation(),true);assert.equal(reservations,2);
 assert.equal(await c.acknowledgeShown(first.requestId),false);
 assert.equal((await send('今天想聊猫')).status,'complete');
 assert.deepEqual(shots[2].map(r=>r.content),['今天想聊猫']);
 assert.equal(reservations,3);
});
