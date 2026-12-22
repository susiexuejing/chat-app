import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountReplyAdapter} from './accountReplyAdapter.mjs';
import {createDevAccountTurn} from './overlay/accountTurn.mjs';

const text='昨天那场会，其实有人回复';
const input={text,consent:true,requestId:'00000000-0000-4000-8000-000000000001'};
function scenario(reason) {
  const used=[], corrections=[];
  const generate=createAccountReplyAdapter({enabled:true,sendAdmitted:async()=>({
    choices:[{finish_reason:reason,message:{role:'assistant',content:'嗯。'}}],
    usage:{prompt_tokens:7,completion_tokens:2}
  })});
  const send=createDevAccountTurn({enabled:true,enableExplicitCorrection:true,generate,
    reserve:async()=>'admitted',compare:async()=>null,
    store:{recordObservation:async()=>assert.fail('should not create')},
    now:()=>Date.parse('2026-12-18T16:01Z'),onUsage:u=>used.push(u),
    applyCorrection:async action=>{corrections.push(action);return {status:'updated'};}});
  return {send,used,corrections};
}
test('same short provider text: stop displays and permits one correction; length and missing finish do neither',async()=>{
  for(const reason of ['stop','length',undefined]){
    const {send,used,corrections}=scenario(reason);
    const reply=await send({},input);
    assert.deepEqual(used,[{inputTokens:7,outputTokens:2}]);
    if(reason==='stop'){
      assert.equal(reply.reply,'嗯。'); assert.equal(corrections.length,1);
    }else{
      assert.deepEqual(reply,{status:'try-again'}); assert.deepEqual(corrections,[]);
    }
  }
});
test('adapter default off makes no provider call',async()=>{
  const run=createAccountReplyAdapter({sendAdmitted:async()=>assert.fail('network touched')});
  await assert.rejects(run(text),/unavailable/);
});
test('round two provider payload contains only prior visible exchange for the authenticated chat',async()=>{
  const scope={owner:'A',thread:'t1'};
  const row={...scope,userText:'今晚记得买牛奶',reply:'好，今晚买牛奶。',verdict:'complete-visible',visibility:'shown'};
  const rows=[];
  const observed=[];
  const context=Object.freeze({verified:true});
  const generate=createAccountReplyAdapter({enabled:true,readOwnedTurnContext:async authenticated=>{
    assert.equal(authenticated,context);return {...scope,rows};},sendAdmitted:async payload=>{
    observed.push(payload);return {choices:[{finish_reason:'stop',message:{role:'assistant',content:row.reply}}]};
  }});
  const send=createDevAccountTurn({enabled:true,enableExplicitCorrection:true,generate,reserve:async()=>'admitted',
    compare:async()=>null,store:{recordObservation:async()=>assert.fail('casual chat saved')},
    applyCorrection:async()=>assert.fail('casual chat caused a correction')});
  const first=await send(context,{...input,text:row.userText});
  rows.push({...row,reply:first.reply},{...row,visibility:'pending',reply:'未展示的回复'},
    {...row,owner:'B',reply:'另一个账号的回复'});
  await send(context,{...input,requestId:'00000000-0000-4000-8000-000000000002',text:'只买一盒'});
  assert.deepEqual(observed[0].history,[]);
  assert.deepEqual(observed[1].history,[{role:'user',content:row.userText},{role:'assistant',content:row.reply}]);
  assert.equal(observed[1].text,'只买一盒');
  assert.equal(Object.hasOwn(observed[1],'owner'),false);
});
