import assert from 'node:assert/strict';
import test from 'node:test';
import {composeQuizAndPath} from './accountDispatch.candidate.mjs';
const base='/ceshi/api/auth/v1/chat-path';
const httpQuiz={http:200,body:{status:'signed-in'}};
const httpPath={http:200,body:{status:'unlinked'}};
const setup=(enablePath=false)=>{
  const calls=[];
  const dispatch=composeQuizAndPath({enablePath,
    dispatchQuiz:(...args)=>(calls.push(['quiz',...args]),httpQuiz),
    dispatchPath:(...args)=>(calls.push(['path',...args]),httpPath),
  });
  return {dispatch,calls};
};
test('legacy quiz routing remains exactly delegated; default blocks all path access',async()=>{
  const {dispatch,calls}=setup();
  const quiz={method:'GET',path:'/ceshi/api/auth/v1/result'};
  assert.equal(await dispatch(quiz,true),httpQuiz);
  assert.equal((await dispatch({method:'GET',path:base},true)).http,404);
  assert.deepEqual(calls,[['quiz',quiz,true]]);
});
test('only exact paths with approved methods and trusted ingress reach the adapter',async()=>{
  const {dispatch,calls}=setup(true);
  assert.equal((await dispatch({method:'GET',path:base,headers:{'x-verified':'true'}},false)).http,404);
  assert.equal((await dispatch({method:'POST',path:base+'/unlink?x=1'},true)).http,404);
  assert.equal((await dispatch({method:'POST',path:base+'/send'},true)).http,404);
  assert.equal((await dispatch({method:'DELETE',path:base+'/unlink'},true)).http,404);
  const headers={origin:'https://dev.douhaoyu.cn'};
  assert.equal(await dispatch({method:'POST',path:base+'/unlink',headers,rawBody:'{}'},true),httpPath);
  assert.deepEqual(calls,[['path',{method:'POST',url:base+'/unlink',headers,rawBody:'{}'},true]]);
});
