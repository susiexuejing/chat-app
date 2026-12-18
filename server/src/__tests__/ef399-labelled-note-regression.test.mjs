import assert from 'node:assert/strict';
import test from 'node:test';
import {body,harness,providerResponse,settle,START,STREAM} from './devEphemeralHarness.mjs';
const cases=[
['明早出门我得带盒桂花糕，帮我写句便签，贴门上提醒自己。','便签内容：“明早出门，记得带桂花糕。”'],
['我刚看了冰箱，不是桂花糕，是绿豆糕。便签上改这几个字就行。','便签内容：「明早出门，记得带绿豆糕。」'],
['对了，改成给小周的一句微信吧。就给我文案，不用帮我发。','小周，我明早带盒绿豆糕。'],
];
test('EF-399 real reply replay keeps complete labelled note and the corrected fact in the next request history', async()=>{
 let cursor=0,afterRequestId,devConversationId;
 const displayed=[];
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:cases[cursor++][1]})});
 for (const [i,[message,expected]] of cases.entries()) {
  const requestId=h.now()+'_note_'+i;
  const run=await h.request('POST',START,{input:body({requestId,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})})});await settle();
  assert.equal(run.res.statusCode,200);
  assert.deepEqual(JSON.parse(h.providerRequests.at(-1).options.body).messages.filter(x=>x.role==='assistant').map(x=>x.content),displayed);
  const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});
  h.tick(3100);await settle();
  const actual=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
  assert.equal(actual,expected,'turn '+(i+1));
  displayed.push(actual);afterRequestId=requestId;devConversationId=run.res.body.devConversationId;
 }
 assert.equal(h.providerRequests.length,3);assert.deepEqual(h.identityCalls(),[]);
});
for(const [title,message,reply] of [
 ['unrequested label','你今天忙吗？',cases[0][1]],
 ['label only quoted by user','原话是“帮我写句便签”。',cases[0][1]],
 ['declined note','还是不要写便签了。',cases[0][1]],
 ['unbalanced quotes',cases[0][0],'便签内容：“记得带桂花糕。'],
 ['analysis inside wrapper',cases[0][0],'便签内容：“推理：先找资料。”'],
]) test('does not publish '+title,async()=>{
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:reply})});
 const run=await h.request('POST',START,{input:body({requestId:h.now()+'_note_control',message,devFreeformQa:true})});
 await settle();assert.equal(run.res.statusCode,200);
 const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
 assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),'');
});

test('replays both real replies including the provider’s changed-note frame', async()=>{
 const first=cases[0][0], correction=cases[1][0], follow=cases[2][0];
 const chain=[
  [first,'便签写好了：“明早出门，记得带桂花糕。”你可以直接抄在纸条上。'],
  [correction,'便签改为：“明早出门，记得带绿豆糕。”'],
  [follow,'小周，我明早带盒绿豆糕。'],
 ];
 let cursor=0,afterRequestId,devConversationId;
 const displayed=[];
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:chain[cursor++][1]})});
 for (const [i,[message,expected]] of chain.entries()) {
  const requestId=h.now()+'_updated_note_'+i;
  const run=await h.request('POST',START,{input:body({requestId,message,devFreeformQa:true,...(i?{afterRequestId,devConversationId}:{})})});await settle();
  assert.equal(run.res.statusCode,200);
  const messages=JSON.parse(h.providerRequests.at(-1).options.body).messages;
  assert.deepEqual(messages.filter(x=>x.role==='assistant').map(x=>x.content),displayed);
  if(i===2) assert.ok(messages.some(x=>x.role==='user'&&x.content.includes(correction)));
  const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});
  h.tick(3100);await settle();
  const actual=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
  assert.equal(actual,expected,'turn '+(i+1));
  displayed.push(actual);afterRequestId=requestId;devConversationId=run.res.body.devConversationId;
 }
 assert.equal(h.providerRequests.length,3);assert.deepEqual(h.identityCalls(),[]);
});

for (const [title,label,allowed] of [
 ['other benign edit formulation','便签已改好',true],
 ['label with a content qualifier','便签内容改成',true],
 ['alternate edit verb','便签已更新为',true],
 ['reject analysis framing','便签分析',false],
 ['reject external promise framing','便签稍后帮你找',false],
]) test(title,async()=>{
 const reply=label+'：「明早记得带绿豆糕。」';
 const h=await harness({now:1796997600000,sharedQaBudget:true,realValidator:true,provider:async()=>providerResponse({text:reply})});
 const run=await h.request('POST',START,{input:body({requestId:h.now()+'_note_variant',message:cases[1][0],devFreeformQa:true})});
 await settle();assert.equal(run.res.statusCode,200);
 const stream=await h.request('GET',STREAM,{query:{sessionId:run.res.body.sessionId}});h.tick(3100);await settle();
 assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),allowed?reply:'');
});
