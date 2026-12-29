import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareReadOnly} from './attachReadOnly.mjs';
const owner='aaaa1111-1111-4111-8111-111111111111';
const browserDigest='a'.repeat(64),sessionDigest='b'.repeat(64);
const dispatchExisting=async()=>({http:204});
function opts(){
 const until=new Date(Date.now()+60_000).toISOString();
 const db={query:async(_,args)=>({rows:[args?{id:owner}:{ready:true}]})};
 return {standing:true,enabled:true,paidRequested:false,db,owner,until,dispatchExisting,
  resolveExistingSession:async()=>({browserDigest,sessionDigest}), verifyHistoryStorage:async()=>true,
  makeHistory:()=>({list:async()=>({status:'history',items:[],next:null}),read:async()=>({status:'not-current'})})};
}
test('never replaces paid dispatch, other environments or an unavailable read store',async()=>{
 for(const changes of [{paidRequested:true},{standing:false},{enabled:false},{verifyHistoryStorage:async()=>false}]){
  assert.equal(await prepareReadOnly({...opts(),...changes}),dispatchExisting);
 }
});
test('read dispatcher mounts only for valid configuration and leaves original login unchanged',async()=>{
 const dispatch=await prepareReadOnly(opts());
 assert.notEqual(dispatch,dispatchExisting);
 assert.equal((await dispatch({method:'POST',path:'/ceshi/api/auth/v1/verify'},true)).http,204);
 const send=operation=>dispatch({method:'POST',path:'/ceshi/api/auth/v1/chat-path/turn',headers:{
  host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie:'test only'
 },rawBody:JSON.stringify({operation})},true);
 assert.deepEqual((await send('latest')).body,{status:'latest',thread:null,readOnly:true});
 assert.equal((await send('resume')).http,404);
});
