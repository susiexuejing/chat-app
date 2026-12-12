import test from 'node:test';
import assert from 'node:assert/strict';
import {preflightDevAccountPath} from './devAccountPreflight.candidate.mjs';
const dev={enabled:true,environment:'DEV'};
test('closed flags and wrong identity do not inspect account tables',async()=>{
  const db={query:()=>assert.fail('must not query')};
  assert.deepEqual(await preflightDevAccountPath({db}),{status:'closed'});
  assert.deepEqual(await preflightDevAccountPath({db,enabled:true,environment:'production'}),{status:'closed'});
  const calls=[];
  const wrong={query:(sql,args)=>(calls.push([sql,args]),{rows:[{expected:false}]})};
  assert.deepEqual(await preflightDevAccountPath({...dev,db:wrong}),{status:'wrong-target'});
  assert.equal(calls.length,1);
  assert.match(calls[0][0],/current_user=.*session_user=.*[\s\S]*inet_server_addr\(\) IS NULL/);
  assert.deepEqual(calls[0][1],['ef_quiz_qa_dev','ef_quiz_account_qa_runtime']);
});
test('only queries current schema privileges, never account contents or any writes',async()=>{
  const calls=[];
  const db={query:(sql,p)=>(calls.push([sql,p]),{rows:[p[0]==='ef_quiz_qa_dev'?{expected:true}:{present:true,allowed:true}]})};
  assert.deepEqual(await preflightDevAccountPath({...dev,db}),{status:'ready'});
  assert.equal(calls.length,11);
  assert.deepEqual(calls[1][1],['ef_quiz_account_dev.chat_path_fixture_account','SELECT']);
  assert.ok(calls.slice(1).every(([sql,[table]])=>sql.startsWith('SELECT')&&table.startsWith('ef_quiz_account_dev.')));
  const incomplete={query:(_s,p)=>({rows:[p[0]==='ef_quiz_qa_dev'?{expected:true}:{present:false,allowed:false}]})};
  assert.deepEqual(await preflightDevAccountPath({...dev,db:incomplete}),{status:'schema-not-ready'});
  assert.deepEqual(await preflightDevAccountPath({...dev,db:{query:()=>{throw Error('private error')}}}),{status:'unavailable'});
});
