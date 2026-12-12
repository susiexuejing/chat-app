import test from 'node:test';
import assert from 'node:assert/strict';
import {FIRST_PATTERN} from './pathStore.mjs';
import {createDevAccountTurn} from './accountTurn.mjs';

const requestId='c1b2342a-157b-47d4-88b8-91dda112f8b7';
const priorId='c1b2342a-157b-47d4-88b8-91dda112f8b8';
const text='昨天开会，我先把大家的事都接过来了。';
const summary={context:'extra-task-assigned',reaction:'took-on-extra-work',followThrough:null};
const evidence='我先把大家的事都接过来了';
const request={requestId,text,consent:true};
const auth={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
const make=(overrides={})=>{
  const calls=[];
  const send=createDevAccountTurn({
    enabled:true,reserve:async(a,r)=>(calls.push(['reserve',a,r]),'admitted'),
    generate:async(t)=>(calls.push(['generate',t]),{reply:'听起来你当时一下子接住了很多事。',observation:{patternKey:FIRST_PATTERN,summary,evidence,relation:'same-cue'},usage:{inputTokens:17,outputTokens:22,other:'private'}}),
    compare:async(a,value)=>(calls.push(['compare',a,value]),priorId),
    store:{recordObservation:async(a,value)=>(calls.push(['save',a,value]),{status:'saved',priorId:value.priorId,hintAnchor:value.priorId?requestId:null})},
    onUsage:async(usage)=>{calls.push(['usage',usage]);},
    ...overrides
  });
  return {send,calls};
};
test('consent and active-account admission are needed before any generation',async()=>{
  const {send,calls}=make();
  assert.equal((await createDevAccountTurn()(auth,request)).status,'not-found');
  assert.equal((await send(null,request)).status,'login-required');
  assert.equal((await send(auth,{...request,consent:false})).status,'consent-required');
  assert.equal((await send(auth,{...request,priorId})).status,'invalid-request');
  assert.equal(calls.length,0);
  for(const gate of ['login-required','limited','already-attempted']){
    const denied=make({reserve:async()=>gate});
    assert.equal((await denied.send(auth,request)).status,gate);
    assert.deepEqual(denied.calls,[]);
  }
});
test('one explicit send, returned hint is anchored to this reply and token accounting only includes numbers',async()=>{
  const {send,calls}=make();
  const r=await send(auth,request);
  assert.deepEqual(r,{status:'complete',requestId,reply:'听起来你当时一下子接住了很多事。',hint:{anchor:requestId}});
  assert.deepEqual(calls,[
    ['reserve',auth,requestId],['generate',text],['usage',{inputTokens:17,outputTokens:22}],
    ['compare',auth,{summary}],['save',auth,{requestId,patternKey:FIRST_PATTERN,summary,priorId}]
  ]);
});
test('invented evidence is not saved, and no own prior means no hint',async()=>{
  const invent=make({generate:async()=>({reply:'回应。',observation:{patternKey:FIRST_PATTERN,summary,evidence:'假的摘录',relation:'same-cue'}})});
  assert.equal((await invent.send(auth,request)).hint,null);
  assert.deepEqual(invent.calls,[['reserve',auth,requestId]]);
  const first=make({compare:async()=>null});
  assert.equal((await first.send(auth,request)).hint,null);
  assert.equal(first.calls.at(-1)[2].priorId,null);
});
test('failed generation never retries; path failure does not hide the valid reply or attach a hint',async()=>{
  let attempts=0;
  const failed=make({generate:async()=>{attempts++;throw Error('provider internals');}});
  assert.deepEqual(await failed.send(auth,request),{status:'try-again'});
  assert.equal(attempts,1);
  const saveError=make({store:{recordObservation:async()=>{throw Error('storage internals');}}});
  const r=await saveError.send(auth,request);
  assert.equal(r.status,'complete'); assert.equal(r.hint,null); assert.equal(r.pathStatus,'not-saved');
});

test('an observation with raw data inside the summary is never sent to storage',async()=>{
  const unsafe=make({generate:async()=>({reply:'回应。',observation:{patternKey:FIRST_PATTERN,summary:{...summary,raw:text},evidence,relation:'same-cue'}})});
  assert.equal((await unsafe.send(auth,request)).hint,null);
  assert.deepEqual(unsafe.calls,[['reserve',auth,requestId]]);
});

test('confirmed continuation updates one record, does not create a new event or show a hint',async()=>{
  const continuation=async()=>({reply:'你后来问清楚了是谁负责。',observation:{
    patternKey:FIRST_PATTERN,evidence,relation:'same-event',
    summary:{...summary,followThrough:'asked-about-ownership'},
  }});
  const updates=[];
  const a=make({generate:continuation,resolveContinuation:async()=>null,store:{
    recordObservation:async()=>assert.fail('do not create an event'),
    continueObservation:async()=>assert.fail('do not update an ambiguous event'),
  }});
  assert.equal((await a.send(auth,request)).hint,null);
  const b=make({generate:continuation,resolveContinuation:async(owner,payload)=>{
    assert.equal(owner,auth);
    assert.equal(payload.requestId,requestId);
    assert.equal(Object.hasOwn(payload,'text'),false);
    return {id:priorId,revision:2};
  },store:{
    recordObservation:async()=>assert.fail('do not create an event'),
    continueObservation:async(owner,input)=>(updates.push([owner,input]),{status:'updated'}),
  }});
  assert.equal((await b.send(auth,request)).hint,null);
  assert.deepEqual(updates,[[auth,{requestId,id:priorId,revision:2,summary:{...summary,followThrough:'asked-about-ownership'}}]]);
});

test('an expired fixture turn never starts a path write after model completion',async()=>{
  const controller=new AbortController();
  const {send,calls}=make({reserve:async(_auth,_id,signal)=>{
    assert.equal(signal,controller.signal);return 'admitted';
  },generate:async(_text,signal)=>{
    assert.equal(signal,controller.signal);controller.abort();
    return {reply:'回应。',observation:{patternKey:FIRST_PATTERN,summary,evidence,relation:'same-cue'}};
  }});
  assert.deepEqual(await send(auth,request,controller.signal),{status:'cancelled'});
  assert.deepEqual(calls,[]);
});
