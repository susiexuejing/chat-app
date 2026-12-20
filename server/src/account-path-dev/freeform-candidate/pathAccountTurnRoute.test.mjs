import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevPathTransport} from './overlay/pathTransport.mjs';
const base='/ceshi/api/auth/v1/chat-path';
const input={requestId:'00000000-0000-4000-8000-000000000001',text:'今天想说点事',consent:true};
const request={method:'POST',url:base+'/turn',rawBody:JSON.stringify(input),
  headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn',cookie:'private', 'content-type':'application/json'}};
const session=Object.freeze({verified:true});
function setup(set={}) {
  const calls=[];
  const dispatch=createDevPathTransport({enabled:true,enableAccountTurn:true,
    resolveExistingSession:async cookie=>cookie==='private'?session:null,
    authorizeFixtureAccount:async auth=>auth===session,
    store:{listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'updated'}),unlinkObservation:async()=>({status:'unlinked'})},
    accountTurn:async (auth,body)=>{calls.push({auth,body});return {status:'complete',reply:'好。'};},...set});
  return {dispatch,calls};
}
test('new route remains closed by default; existing GET is unchanged',async()=>{
  const {dispatch,calls}=setup({enableAccountTurn:false});
  assert.equal((await dispatch(request,true)).http,404);
  assert.equal((await dispatch({...request,method:'GET',url:base,rawBody:''},true)).http,200);
  assert.deepEqual(calls,[]);
});
test('new route passes only authenticated session and accepted input',async()=>{
  const {dispatch,calls}=setup();
  assert.equal((await dispatch(request,true)).body.reply,'好。');
  assert.deepEqual(calls,[{auth:session,body:input}]);
});
test('no send with unverified ingress, unauthenticated, nonfixture, or unrecognized fields',async()=>{
  const {dispatch,calls}=setup();
  assert.equal((await dispatch(request,false)).http,404);
  assert.equal((await dispatch({...request,headers:{...request.headers,cookie:undefined}},true)).http,401);
  assert.equal((await dispatch({...request,rawBody:JSON.stringify({...input,history:[]})},true)).http,400);
  assert.equal((await setup({authorizeFixtureAccount:async()=>false}).dispatch(request,true)).http,404);
  assert.deepEqual(calls,[]);
});
test('shown acknowledgment carries only a matched request and is never a model send',async()=>{
 const confirmed=[];
 const a=setup({acknowledgeShown:async (auth,id)=>{confirmed.push([auth,id]);return id===input.requestId;}});
 const ack={...request,url:base+'/turn/shown',rawBody:JSON.stringify({requestId:input.requestId})};
 assert.equal((await a.dispatch(ack,true)).body.status,'shown');
 assert.equal((await a.dispatch({...ack,rawBody:JSON.stringify({requestId:input.requestId,reply:'injected'})},true)).http,400);
 assert.equal((await a.dispatch(ack,false)).http,404);
 assert.equal((await a.dispatch({...ack,headers:{...ack.headers,cookie:'unknown'}},true)).http,401);
 assert.equal((await a.dispatch({...ack,rawBody:JSON.stringify({requestId:'00000000-0000-4000-8000-000000000002'})},true)).http,409);
 assert.equal(a.calls.length,0);assert.equal(confirmed.length,2);
 assert.deepEqual(confirmed[0],[session,input.requestId]);
});
