import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevAccountTurn} from './overlay/accountTurn.mjs';

const input={text:'昨天那场会，其实有人回复',consent:true,requestId:'00000000-0000-4000-8000-000000000001'};
const observation={patternKey:'carry-responsibility-first',relation:'new-cue',evidence:'昨天那场会',
  summary:{context:'meeting-no-reply',reaction:'questioned-own-words'}};
function scenario({enableExplicitCorrection=true,verdict='complete-visible',status='updated'}={}){
  const seen=[];
  const send=createDevAccountTurn({enabled:true,enableExplicitCorrection,
    now:()=>Date.parse('2026-12-18T16:01Z'),reserve:async()=>'admitted',
    generate:async()=>({reply:'我知道了。',verdict,observation}),compare:async()=>null,
    store:{recordObservation:async()=>{seen.push('legacy-save');return {status:'saved'};}},
    applyCorrection:async()=>{seen.push('correction');return {status};}});
  return {send,seen};
}
test('recognized no-match correction does not fall back to saving model observation',async()=>{
  const {send,seen}=scenario({status:'not-current'});
  assert.equal((await send({},input)).pathStatus,'not-saved');
  assert.deepEqual(seen,['correction']);
});
test('correction cannot proceed on unverified output',async()=>{
  const {send,seen}=scenario({verdict:'truncated'});
  assert.deepEqual(await send({},input),{status:'try-again'});
  assert.deepEqual(seen,[]);
});
test('with gate off, existing turn behavior is unchanged',async()=>{
  const {send,seen}=scenario({enableExplicitCorrection:false});
  assert.equal((await send({},input)).status,'complete');
  assert.deepEqual(seen,['legacy-save']);
});
test('new mode still chats without path consent, and no write is attempted',async()=>{
  const {send,seen}=scenario();
  const result=await send({}, {...input,consent:false});
  assert.equal(result.reply,'我知道了。');
  assert.deepEqual(seen,[]);
});
test('first save requires explicit completed experience and healthy provider; topic changes do not save',async()=>{
 const writes=[], session={valid:true};
 let verdict='complete-visible';
 const send=createDevAccountTurn({enabled:true,enableExplicitCorrection:true,
   now:()=>Date.parse('2026-12-18T16:01Z'),reserve:async()=>'admitted',
   generate:async()=>({reply:'我听见了。',verdict,observation}),
   compare:async()=>null,store:{recordObservation:async()=>assert.fail('legacy path writer used')},
   applyCorrection:async()=>assert.fail('unexpected correction'),
   saveDatedObservation:async (auth,data)=>{assert.equal(auth,session);writes.push(data);return {status:'saved',hintAnchor:data.requestId};}});
 await send(session,{...input,text:'昨天会上，我说完没人接话。'});
 await send(session,{...input,text:'对了，冰箱还差一盒牛奶。'});
 assert.deepEqual(writes,[]);
 const completeExperience={...input,text:'昨天会上，我说完没人接话。我就想是不是我说错了。'};
 verdict='truncated';await send(session,completeExperience);assert.deepEqual(writes,[]);
 verdict='complete-visible';await send(session,{...completeExperience,consent:false});assert.deepEqual(writes,[]);
 assert.deepEqual((await send(session,completeExperience)).hint,{anchor:input.requestId});
 assert.equal(writes.length,1);assert.equal(writes[0].eventDay,'2026-12-18');
 assert.equal(writes[0].summary.followThrough,null);assert.equal('text' in writes[0],false);
});
