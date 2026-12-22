import test from 'node:test';
import assert from 'node:assert/strict';
import {composeVisibleFreeformAccount as compose} from './composeVisibleFreeformAccount.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const input=(n,text)=>({requestId:id(n),text,consent:false});
const reserve=async()=> 'admitted';
const transaction=async()=>assert.fail('no path requested');
const dependencies={enabled:true,environment:'DEV',reserve,transaction,onUsage:()=>{},
 resolveScope:async session=>['fixture-a','fixture-b'].includes(session)?
   {owner:session,thread:'fixture-thread',session}:null};

test('standing composition stays off without a server scope, DEV flag or admitted transport',()=>{
 for(const extra of [{resolveScope:undefined},{enabled:false},{environment:'PROD'},{sendAdmitted:undefined}])
   assert.equal(compose({...dependencies,sendAdmitted:async()=>{},...extra}),undefined);
});

test('real account handler passes only acknowledged current-account replies to the mocked transport',async()=>{
 const seen=[];
 const {accountTurn,acknowledgeShown}=compose({...dependencies,sendAdmitted:async payload=>{
   seen.push(payload);
   return {choices:[{finish_reason:'stop',message:{role:'assistant',content:'嗯。'}}]};
 }});
 assert.equal((await accountTurn('missing',input(1,'先替我记个事'))).status,'login-required');
 assert.equal(seen.length,0);
 assert.equal((await accountTurn('fixture-a',input(2,'帮我记一下，回去买牛奶'))).reply,'嗯。');
 assert.equal(await acknowledgeShown('fixture-b',id(2)),false);
 assert.equal(await acknowledgeShown('fixture-a',id(2)),true);
 await accountTurn('fixture-a',input(3,'对了，要无糖的'));
 await accountTurn('fixture-b',input(4,'你刚才说什么？'));
 assert.deepEqual(seen[1].history,[{role:'user',content:'帮我记一下，回去买牛奶'},{role:'assistant',content:'嗯。'}]);
 assert.deepEqual(seen[2].history,[]);
});
