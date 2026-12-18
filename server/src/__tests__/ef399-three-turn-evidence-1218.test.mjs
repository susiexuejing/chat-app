import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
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

const fixture=t=>{const evidenceDir=mkdtempSync(join(tmpdir(),'ef399-adaptive-integration-'));t.after(()=>rmSync(evidenceDir,{recursive:true,force:true}));return evidenceDir;};
function register(dir,ordinal,message){
 const path=join(dir,'new-'+ordinal);writeFileSync(path,createHash('sha256').update(message).digest('hex')+'\n',{mode:0o600});
 renameSync(path,join(dir,'input-'+ordinal+'.sha256'));
}
test('chose follow-up from visible response; same provider, UI and actual carried history verified',async t=>{
 const evidenceDir=fixture(t),raws=['抽屉先不用翻了。你刚说茶还没泡，先泡杯茶也行。','今晚记得备份照片。','好。'];
 let cursor=0,devConversationId,afterRequestId;const displayed=[];
 const h=await harness({now:1796997600000,evidenceDir,adaptiveEvidence:true,sharedQaBudget:true,provider:async()=>providerResponse({text:raws[cursor++]})});
 for(let i=0;i<3;i++){
   let message;
   if(i===0) message='翻抽屉没翻到照片。茶还没泡，我也不想再找了。';
   else if(i===1) {
     assert.match(displayed.at(-1),/泡杯茶/);
     message='茶泡好了。对了，照片今晚得备份，你给我写一句就行。';
   } else {
     assert.equal(displayed.at(-1),'今晚记得备份照片。');
     message='行，这句就够了，不用再说了。';
   }
   register(evidenceDir,i+1,message);
   const run=await h.request('POST',START,{input:body({requestId:h.now()+'_adaptive_'+i,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})})});
   await settle();assert.equal(run.res.statusCode,200);
   assert.deepEqual(JSON.parse(h.providerRequests.at(-1).options.body).messages.filter(m=>m.role==='assistant').map(m=>m.content),displayed);
   afterRequestId=run.req.body.requestId;devConversationId=run.res.body.devConversationId;
   const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
   const visible=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
   assert.equal(visible,raws[i]);assert.equal(stream.events().at(-1)?.eventType,'turn.completed');
   const sent=JSON.parse(readFileSync(join(evidenceDir,(i+1)+'-sent.json'),'utf8'));
   const final=JSON.parse(readFileSync(join(evidenceDir,(i+1)+'-final.json'),'utf8'));
   assert.deepEqual(sent,{sequence:i+1,turn:afterRequestId,assistantHistory:displayed});
   assert.deepEqual(final,{sequence:i+1,turn:afterRequestId,complete:true,text:raws[i]});
   assert.ok(!Object.hasOwn(sent,'message'));displayed.push(visible);
 }
 assert.equal(h.providerRequests.length,3);assert.deepEqual(h.identityCalls(),[]);
});
test('unregistered rewording stops before reserve, evidence write and dispatch',async t=>{
 const evidenceDir=fixture(t);
 const h=await harness({now:1796997600000,evidenceDir,adaptiveEvidence:true,sharedQaBudget:true});
 register(evidenceDir,1,'已经登记的虚构句。');
 await h.request('POST',START,{input:body({requestId:h.now()+'_adaptive_denied',message:'未登记的句子。',devFreeformQa:true})});
 await settle();assert.equal(h.providerRequests.length,0);assert.equal(h.calls.filter(c=>c.name==='qa.budget.reserve').length,0);
 assert.deepEqual(readdirSync(evidenceDir),['input-1.sha256']);assert.deepEqual(h.identityCalls(),[]);
});
test('adaptive on does not inspect ordinary chat, even with identical registered text',async t=>{
 const evidenceDir=fixture(t),text='刚才那张照片我忘记放哪里了。';
 register(evidenceDir,1,text);
 const h=await harness({now:1796997600000,evidenceDir,adaptiveEvidence:true,sharedQaBudget:true});
 const run=await h.request('POST',ORDINARY_START,{input:{roleId:'clever-fox',message:text}});
 await settle();assert.equal(run.res.statusCode,200);assert.equal(Object.hasOwn(run.res.body,'requestMode'),false);
 const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
 assert.equal(stream.res.ended,true);
 assert.equal(h.calls.filter(c=>c.name==='qa.budget.reserve').length,0);
 assert.deepEqual(readdirSync(evidenceDir),['input-1.sha256']);
});
test('production and a different anonymous owner cannot use adaptive capture',async t=>{
 const evidenceDir=fixture(t),text='登记供本地测试的一句话。';register(evidenceDir,1,text);
 for(const [nodeEnv,owner] of [['production',undefined],['development','not-the-paired-anonymous-owner']]){
  const h=await harness({now:1796997600000,nodeEnv,evidenceDir,adaptiveEvidence:true,sharedQaBudget:true});
  const run=await h.request('POST',START,{owner,input:body({requestId:h.now()+'_adaptive_isolation',message:text,devFreeformQa:true})});await settle();
  assert.ok(run.res.statusCode>=400);assert.equal(h.providerRequests.length,0);assert.equal(h.calls.filter(c=>c.name==='qa.budget.reserve').length,0);
 }
 assert.deepEqual(readdirSync(evidenceDir),['input-1.sha256']);
});
