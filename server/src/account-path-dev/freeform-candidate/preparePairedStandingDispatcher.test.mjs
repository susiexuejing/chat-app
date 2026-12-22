import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePairedStandingDispatcher} from './preparePairedStandingDispatcher.mjs';
const no=()=>assert.fail('unexpected call');
const quiz=async()=>({http:200,body:{legacy:true}});
const testDb={query:async(sql,args)=>{
 if(sql.includes(' AS ready FROM target'))return {rows:[{ready:true}]};
 if(sql.includes(' AS expected'))return {rows:[{expected:true}]};
 if(sql.includes(' AS present'))return {rows:[{present:true,allowed:true}]};
 throw Error('unexpected query');
}};
const run={enabled:true,environment:'DEV',db:testDb,transaction:no,dispatchQuiz:quiz,
 resolveExistingSession:async()=>null,connectBudgetHandoff:()=>no,verifyBudgetChannel:async()=>true};
test('coupled candidate preserves the existing quiz and closes both old synthetic and unsigned chat',async()=>{
 const r=await preparePairedStandingDispatcher(run);
 assert.equal(r.ready,true);
 assert.deepEqual(await r.dispatch({method:'GET',path:'/ceshi/api/auth/v1/result'},true),await quiz());
 assert.equal((await r.dispatch({method:'POST',path:'/ceshi/api/auth/v1/chat-path/rehearse'},true)).http,404);
 assert.equal((await r.dispatch({method:'POST',path:'/ceshi/api/auth/v1/chat-path/turn'},false)).http,404);
 assert.equal((await r.dispatch({method:'POST',path:'/ceshi/api/auth/v1/chat-path/turn',headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn'}},true)).http,401);
});
test('missing sidecar or missing shared budget cannot activate the replacement',async()=>{
 const closed=await preparePairedStandingDispatcher({...run,db:{query:async()=>({rows:[]})},verifyBudgetChannel:no});
 assert.deepEqual(closed,{ready:false,reason:'storage'});
 assert.deepEqual(await preparePairedStandingDispatcher({...run,verifyBudgetChannel:async()=>false,connectBudgetHandoff:no}),{ready:false,reason:'shared-budget'});
 assert.deepEqual(await preparePairedStandingDispatcher({...run,environment:'production',db:{query:no}}),{ready:false,reason:'disabled'});
});
