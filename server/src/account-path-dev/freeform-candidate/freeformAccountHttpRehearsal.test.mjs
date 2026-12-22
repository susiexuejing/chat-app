import test from 'node:test';
import assert from 'node:assert/strict';
import {composeVisibleFreeformAccount} from './composeVisibleFreeformAccount.mjs';
import {createDevPathTransport} from './overlay/pathTransport.mjs';
import {composeQuizAndPath} from './overlay/accountDispatch.mjs';

const base='/ceshi/api/auth/v1/chat-path';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function setup(enabled){
 const payloads=[];
 const reply='嗯，那就先记无糖牛奶。';
 const session={A:{owner:'a',session:'a-session',thread:'a-thread'},B:{owner:'b',session:'b-session',thread:'b-thread'}};
 const account=composeVisibleFreeformAccount({enabled,environment:'DEV',resolveScope:async auth=>Object.values(session).find(s=>s===auth),
  reserve:async()=> 'admitted',onUsage:()=>{},transaction:async()=>assert.fail('mock rehearsal requests no path writes'),
  sendAdmitted:async payload=>{payloads.push(payload);return {choices:[{finish_reason:'stop',message:{role:'assistant',content:reply}}]};}});
 const dispatchPath=createDevPathTransport({enabled:true,enableAccountTurn:enabled,
  ...(account??{}),resolveExistingSession:async key=>session[key]??null,
  authorizeFixtureAccount:async auth=>Object.values(session).includes(auth),
  store:{listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'updated'}),unlinkObservation:async()=>({status:'unlinked'})},
 });
 const legacy=(req,verified)=>({http:200,body:{legacy:true,path:req.path,verified}});
 const dispatch=composeQuizAndPath({dispatchQuiz:legacy,dispatchPath,enablePath:true,enableAccountTurn:enabled});
 const post=(path,key,fields)=>dispatch({method:'POST',path,headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn',cookie:key,'content-type':'application/json'},rawBody:JSON.stringify(fields)},true);
 return {payloads,reply,post,dispatch};
}
test('existing account dispatch + authenticated turn + display receipt + next mock payload',async()=>{
 const x=setup(true);
 const first='回家路上买盒无糖牛奶，帮我记一下。';
 assert.equal((await x.post(base+'/turn','A',{requestId:id(1),text:first,consent:false})).body.reply,x.reply);
 assert.equal((await x.post(base+'/turn/shown','B',{requestId:id(1)})).http,409);
 assert.equal((await x.post(base+'/turn/shown','A',{requestId:id(1)})).body.status,'shown');
 assert.equal(x.payloads.length,1);
 await x.post(base+'/turn','A',{requestId:id(2),text:'对，别买成有糖的。',consent:false});
 assert.deepEqual(x.payloads[1].history,[{role:'user',content:first},{role:'assistant',content:x.reply}]);
});
test('rollback flag closes both new routes and does not intercept legacy report',async()=>{
 const x=setup(false);
 assert.equal((await x.post(base+'/turn','A',{requestId:id(1),text:'你好',consent:false})).http,404);
 assert.equal((await x.post(base+'/turn/shown','A',{requestId:id(1)})).http,404);
 const report='/ceshi/api/auth/v1/result';
 assert.deepEqual((await x.dispatch({method:'GET',path:report},true)).body,{legacy:true,path:report,verified:true});
 assert.equal(x.payloads.length,0);
});
