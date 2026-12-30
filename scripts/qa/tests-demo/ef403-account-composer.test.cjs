'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createAccountComposer}=require('../../../client/features/account-freeform-candidate/accountComposer');
const setup=(send,timeoutMs)=>{
 let current, id=0;
 const ui=createAccountComposer({send,newId:()=>String(++id),update:s=>{current=s;},timeoutMs});
 return {ui,state:()=>current};
};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test('one waiting bubble, failures keep it, manual retry keeps the same bubble and shows the reply verbatim',async()=>{
 const first=deferred(),calls=[];
 const {ui,state}=setup(input=>{calls.push(input);return calls.length===1?first.promise:Promise.resolve({status:'complete',requestId:input.requestId,reply:'  嗯。\n'});});
 ui.edit('  今天去散步。  ');
 const pending=ui.submit(false); await ui.submit(false);
 assert.equal(calls.length,1); assert.equal(state().draft,''); assert.equal(state().messages.length,0);
 const bubble=state().outgoing;
 assert.equal(bubble.status,'pending');
 first.resolve({status:'try-again'}); await pending;
 assert.equal(state().outgoing.status,'failed'); assert.equal(calls.length,1);
 const retry=ui.retry(); await ui.retry(); await retry;
 assert.equal(calls.length,2); assert.notEqual(calls[0].requestId,calls[1].requestId);
 assert.equal(calls[0].text,calls[1].text);
 assert.equal(state().outgoing,null); assert.equal(state().messages.length,1);
 assert.equal(state().messages[0].id,bubble.id);
 assert.equal(state().messages[0].reply,'  嗯。\n');
});
test('timeout aborts an unresolved transport; late result cannot populate a reset chat',async()=>{
 const old=deferred(); let signal;
 const {ui,state}=setup((_,s)=>{signal=s;return old.promise;},5);
 ui.edit('今天下雨。');
 await ui.submit(false);
 assert.equal(signal.aborted,true);
 assert.equal(state().status,'timed-out');
 assert.equal(state().outgoing.text,'今天下雨。');
 ui.reset();
 old.resolve({status:'complete',requestId:'1',reply:'旧回复'});
 await old.promise;
 assert.deepEqual(state().messages,[]);
 assert.equal(state().outgoing,null);
});
test('blank and quota denial do not create a repeat provider request',async()=>{
 let count=0;
 const {ui,state}=setup(async()=>{count++;return {status:'limited'};});
 ui.edit(' \n'); await ui.submit(false); assert.equal(count,0);
 ui.edit('你好'); await ui.submit(false); await ui.retry();
 assert.equal(count,1); assert.equal(state().status,'limited');
});

test('stored transcript reassembles across page boundaries and resumes only the shown request',async()=>{
 const {restoreAccountThread}=require('../../../client/features/account-freeform-candidate/restoreAccountThread');
 const first={role:'user',position:'2',requestId:'first',content:'今天走了会儿。'};
 const last={role:'assistant',position:'3',requestId:'first',content:'好。'};
 const resumes=[];
 const result=await restoreAccountThread({
   read:async(_,after)=>({status:'transcript',title:'散步',items:after===null?[first]:[last],next:after===null?'2':null}),
   resume:async(...args)=>{resumes.push(args);return {status:'ready'};},
 },'old-thread');
 assert.equal(result.status,'ready');
 assert.deepEqual(resumes,[['old-thread','first',undefined]]);
 assert.deepEqual(result.messages.map(r=>[r.text,r.reply,r.restored]),[['今天走了会儿。','好。',true]]);
 const malformed=await restoreAccountThread({
   read:async()=>({status:'transcript',items:[first],next:null}),resume:async()=>assert.fail('nothing complete'),
 },'old-thread');
 assert.equal(malformed.status,'try-again');
});

test('parking an outstanding request leaves its signal live and suppresses late visible updates',async()=>{
 const held=deferred();let last,signal,count=0;
 const ui=createAccountComposer({send:(_,s)=>{signal=s;return held.promise;},newId:()=>String(++count),update:s=>{last=s;}});
 ui.edit('旧对话。');
 const running=ui.submit(false);
 let settlement;
 assert.equal(ui.park(status=>{settlement=status;}),true);
 assert.equal(signal.aborted,false);
 held.resolve({status:'complete',requestId:'1',reply:'迟到的旧回复。'});
 await running;
 assert.equal(last.status,'pending');
 assert.equal(last.messages.length,0);
 assert.equal(settlement,'idle');
});

test('unavailable or rejected send on an open chat retains one message and allows a single manual retry',async()=>{
 for(const status of ['not-available','not-permitted']){
  const calls=[];
  const {ui,state}=setup(async input=>{calls.push(input);return calls.length===1?{status}:{status:'complete',requestId:input.requestId,reply:'收到'};});
  ui.edit('虚构测试'); await ui.submit(false);
  const id=state().outgoing.id;
  assert.equal(state().status,status); assert.equal(calls.length,1);
  await ui.retry();
  assert.equal(calls.length,2); assert.equal(state().messages.length,1);
  assert.equal(state().messages[0].id,id); assert.equal(state().messages[0].reply,'收到');
  assert.notEqual(calls[0].requestId,calls[1].requestId);
  assert.equal(calls[0].text,calls[1].text);
 }
});
test('expired login, limit and stale conversation remain non-retryable',async()=>{
 for(const status of ['login-required','limited','not-current']){
  let calls=0;const {ui,state}=setup(async()=>{calls++;return {status};});
  ui.edit('虚构测试');await ui.submit(false);await ui.retry();
  assert.equal(calls,1); assert.equal(state().status,status);
 }
});
