import test from 'node:test';
import assert from 'node:assert/strict';
import {composeStandingDevPath} from './composeStandingDevPath.candidate.mjs';
const base='/ceshi/api/auth/v1/';
const call=(route, method='GET', headers={})=>({path:base+route,method,headers:{host:'dev.douhaoyu.cn',...headers}});
const quiz=async()=>({http:200,body:{status:'legacy-quiz'}});
const resolveExistingSession=async()=>({browserDigest:'1'.repeat(64),sessionDigest:'2'.repeat(64)});

test('unchanged quiz and invisible path when launch is off or DEV identity/grants do not match',async()=>{
  const fakeDb={query:()=>assert.fail('no database access')};
  const closed=[{}, {enabled:true,environment:'production'}];
  for(const opt of closed) {
    const dispatch=await composeStandingDevPath({...opt,db:fakeDb,dispatchQuiz:quiz,resolveExistingSession});
    assert.equal((await dispatch(call('chat-path'),true)).http,404);
    assert.equal((await dispatch(call('result'),true)).body.status,'legacy-quiz');
  }
  const wrong=await composeStandingDevPath({enabled:true,environment:'DEV',dispatchQuiz:quiz,resolveExistingSession,
    db:{query:async()=>({rows:[{expected:false}]})}});
  assert.equal((await wrong(call('chat-path'),true)).http,404);
  assert.equal((await wrong(call('result'),true)).http,200);
});

test('eligible account checks are exact, and model sending is not inherently opened',async()=>{
  let queries=0;
  const db={query:async(sql,params)=>{
    queries++;
    if(params[0]==='ef_quiz_qa_dev') return {rows:[{expected:true}]};
    if (/has_table_privilege/.test(sql)) return {rows:[{present:true,allowed:true}]};
    if (/chat_path_fixture_account f/.test(sql)) return {rows:[{admitted:false}]};
    assert.fail('store must stay untouched for non-fixture sessions');
  }};
  const dispatch=await composeStandingDevPath({enabled:true,environment:'DEV',db,dispatchQuiz:quiz,resolveExistingSession});
  const boot=queries;
  assert.equal((await dispatch(call('chat-path/rehearse','POST'),true)).http,404);
  assert.equal((await dispatch(call('chat-path','GET',{cookie:'fixture'}),false)).http,404);
  assert.equal(queries,boot);
  assert.equal((await dispatch(call('chat-path'),true)).http,401);
  assert.equal((await dispatch(call('chat-path','GET',{cookie:'fixture'}),true)).http,404);
  assert.equal(queries,boot+1);
});
