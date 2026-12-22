import test from 'node:test';
import assert from 'node:assert/strict';
import {bindVisibleAccountContext as bind} from './bindVisibleAccountContext.mjs';
import {buildVisibleProviderHistory as buildHistory} from './visibleProviderHistory.mjs';
import {createAccountReplyAdapter} from './accountReplyAdapter.mjs';
const a={owner:'A',thread:'one',session:'a'};
const b={owner:'B',thread:'one',session:'b'};
test('actual next provider payload differs only when first reply was acknowledged by the same account thread',async()=>{
 for(const shown of [false,true]){
   const context=bind({resolveScope:async proof=>proof==='a'?a:b});
   const payloads=[];
   const generate=createAccountReplyAdapter({enabled:true,readOwnedTurnContext:context.readOwnedTurnContext,sendAdmitted:async x=>{
     payloads.push(x);
     return {choices:[{finish_reason:'stop',message:{role:'assistant',content:'嗯。'}}]};
   }});
   const send=context.wrapTurn(async (session,x,signal)=>{
     const {reply}=await generate(x.text,signal,session,x.requestId);
     return {status:'complete',requestId:x.requestId,reply};
   });
   await send('a',{text:'帮我留个提醒',requestId:'one',consent:false});
   assert.equal(await context.acknowledgeShown('b','one'),false);
   if(shown)assert.equal(await context.acknowledgeShown('a','one'),true);
   await send('a',{text:'改成买一盒牛奶',requestId:'two',consent:false});
   assert.deepEqual(payloads[1].history,shown?[{role:'user',content:'帮我留个提醒'},{role:'assistant',content:'嗯。'}]:[]);
   const other=await context.readOwnedTurnContext('b');
   assert.deepEqual(buildHistory(other.rows,other),[]);
 }
});
test('scope invalidation during the response prevents old reply and its receipt from being returned',async()=>{
 let active=true;
 const context=bind({resolveScope:async()=>active?a:null});
 const send=context.wrapTurn(async()=>{active=false;return{status:'complete',requestId:'one',reply:'旧回复'};});
 assert.deepEqual(await send('a',{text:'上个对话'}),{status:'login-required'});
 assert.equal(await context.acknowledgeShown('a','one'),false);
});
