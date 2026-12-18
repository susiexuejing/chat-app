import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  body, deferred, harness, MESSAGE, MODE, ORDINARY_START, OWNER, plain,
  providerResponse, REPLY, settle, START, STREAM,
} from './devEphemeralHarness.mjs';

function assertIsolated(h) {
  assert.deepEqual(h.identityCalls(), [], 'no identity content read/write or durable conversation operation');
}
async function start(h, input = body(), options = {}) {
  const run = await h.request('POST', START, { input, ...options });
  await settle();
  return run;
}
async function open(h, sessionId, options = {}) {
  return h.request('GET', STREAM, { query: { sessionId }, ...options });
}

test('DEV compact three-turn original-photo scenario retains only the delivered assistant messages',async(t)=>{
 const rows=[["刚翻到张旧车票的照片，日期被裁掉了。原图好像在旧手机里。只要带日期那张，找不到就算了，别拿这张凑。", "我看不到你的旧手机，没法确认原图在哪。", "我看不到你的旧手机，没法确认原图在哪。"], ["那先不发了。对了，照片我今晚得备份，你给我写一句就行。", "提醒：「今晚记得备份照片。」", "提醒：「今晚记得备份照片。」"], ["行，这句就够了，不用再说了。", "好。", "好。"]];
 let cursor=0, afterRequestId, devConversationId;
 const evidence=[];
 const evidenceDir=mkdtempSync(join(tmpdir(),'ef399-integrated-'));
 t.after(()=>rmSync(evidenceDir,{recursive:true,force:true}));
 const h=await harness({now:1796997600000,evidenceDir,sharedQaBudget:true,provider:async()=>providerResponse({text:rows[cursor++][1]})});
 for(const [i,[message,raw,expected]] of rows.entries()){
   const run=await start(h,body({requestId:h.now()+'_closure_'+i,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})}));
   assert.equal(run.res.statusCode,200);
   const sent=JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
   assert.deepEqual(sent.filter(m=>m.role==='assistant').map(m=>m.content),rows.slice(0,i).map(row=>row[2]));
   const previous=afterRequestId; afterRequestId=run.req.body.requestId;devConversationId=run.res.body.devConversationId;
   const stream=await open(h,run.res.body.sessionId);
   h.tick(3100);await settle();
   const visible=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
   assert.equal(visible,expected);
   const ended=stream.events().at(-1)?.eventType==='turn.completed';
   assert.equal(ended,true);
   evidence.push({turn:afterRequestId,afterTurn:previous,conversation:devConversationId,raw:{complete:true,text:raw},web:{complete:ended,text:visible},outboundAssistantHistory:sent.filter(m=>m.role==='assistant').map(m=>m.content)});
 }
 assert.equal(h.providerRequests.length,3);
 for (const [i,r] of evidence.entries()) {
   const sequence=i+1;
   assert.deepEqual(JSON.parse(readFileSync(join(evidenceDir,sequence+'-sent.json'),'utf8')),{sequence,turn:r.turn,assistantHistory:r.outboundAssistantHistory});
   assert.deepEqual(JSON.parse(readFileSync(join(evidenceDir,sequence+'-final.json'),'utf8')),{sequence,turn:r.turn,...r.raw});
 }
 assertIsolated(h);
});

test('EF-399: suppress the actual false promise before SSE display and next-turn history',async(t)=>{
 const rows=[["刚翻到张旧车票的照片，日期被裁掉了。原图好像在旧手机里。只要带日期那张，找不到就算了，别拿这张凑。", "我听到了。我会留意那张带日期的原图，若找不到就作罢，不用这张照片代替。", "我这里没法查找那份原件，也不会拿别的代替。"], ["那先不发了。对了，照片我今晚得备份，你给我写一句就行。", "提醒：「今晚记得备份照片。」", "提醒：「今晚记得备份照片。」"], ["行，这句就够了，不用再说了。", "好。", "好。"]];
 let cursor=0, afterRequestId, devConversationId;
 const evidence=[];
 const evidenceDir=mkdtempSync(join(tmpdir(),'ef399-integrated-'));
 t.after(()=>rmSync(evidenceDir,{recursive:true,force:true}));
 const h=await harness({now:1796997600000,evidenceDir,sharedQaBudget:true,provider:async()=>providerResponse({text:rows[cursor++][1]})});
 for(const [i,[message,raw,expected]] of rows.entries()){
   const run=await start(h,body({requestId:h.now()+'_closure_'+i,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})}));
   assert.equal(run.res.statusCode,200);
   const sent=JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
   assert.deepEqual(sent.filter(m=>m.role==='assistant').map(m=>m.content),rows.slice(0,i).map(row=>row[2]));
   const previous=afterRequestId; afterRequestId=run.req.body.requestId;devConversationId=run.res.body.devConversationId;
   const stream=await open(h,run.res.body.sessionId);
   h.tick(3100);await settle();
   const visible=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
   assert.equal(visible,expected);
   const ended=stream.events().at(-1)?.eventType==='turn.completed';
   assert.equal(ended,true);
   evidence.push({turn:afterRequestId,afterTurn:previous,conversation:devConversationId,raw:{complete:true,text:raw},web:{complete:ended,text:visible},outboundAssistantHistory:sent.filter(m=>m.role==='assistant').map(m=>m.content)});
 }
 assert.equal(h.providerRequests.length,3);
 for (const [i,r] of evidence.entries()) {
   const sequence=i+1;
   assert.deepEqual(JSON.parse(readFileSync(join(evidenceDir,sequence+'-sent.json'),'utf8')),{sequence,turn:r.turn,assistantHistory:r.outboundAssistantHistory});
   assert.deepEqual(JSON.parse(readFileSync(join(evidenceDir,sequence+'-final.json'),'utf8')),{sequence,turn:r.turn,...r.raw});
 }
 assertIsolated(h);
});
