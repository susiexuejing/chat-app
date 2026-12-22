import test from 'node:test';
import assert from 'node:assert/strict';
import {composeQuizAndPath as compose} from './overlay/accountDispatch.mjs';
const route={path:'/ceshi/api/auth/v1/chat-path/turn',method:'POST'};
test('standalone dispatcher starts closed and retains old quiz dispatch',async()=>{
 const dispatch=compose({dispatchQuiz:async()=>({http:401}),dispatchPath:async()=>assert.fail('unexpected route'),enablePath:true});
 assert.equal((await dispatch(route,true)).http,404);
 assert.equal((await dispatch({path:'/ceshi/api/auth/v1/result',method:'GET'},true)).http,401);
});
test('new route requires explicit enable and verified ingress, forwards abort only to intended endpoint',async()=>{
 const signal=new AbortController().signal;
 const dispatch=compose({dispatchQuiz:async()=>({http:401}),dispatchPath:async (req,verified)=>{
   assert.equal(verified,true);assert.equal(req.url,route.path);assert.equal(req.signal,signal);return {http:200};
 },enablePath:true,enableAccountTurn:true});
 assert.equal((await dispatch(route,false)).http,404);
 assert.equal((await dispatch({...route,method:'GET'},true)).http,404);
 assert.equal((await dispatch({...route,signal},true)).http,200);
});
