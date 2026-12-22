import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCorrectionAfterVisibleTurn as run} from './afterVisibleTurn.mjs';
const base={input:'昨天那场会，其实有人回复',nowMs:Date.parse('2026-12-18T16:01Z'),
  session:'verified-session',verdict:'complete-visible',captureConfirmed:true};
test('visible completed turn forwards only structured correction and verified session, not raw chat',async()=>{
  const result=await run(async v=>v,base);
  assert.deepEqual(result,{session:'verified-session',completedReply:true,captureConfirmed:true,
    reference:{eventDay:'2026-12-18',eventKey:'meeting'},replacementFact:'reply-received'});
});
test('truncated, canceled, blocked, unsupported and opted-out turns do not touch the store',async()=>{
  const never=async()=>{assert.fail('unexpected store call');};
  for(const patch of [{verdict:'truncated'},{aborted:true},{verdict:'blocked'},
    {verdict:'provider-error'},{captureConfirmed:false},{input:'今天好累'},{captureConfirmed:'true'}]){
    assert.deepEqual(await run(never,{...base,...patch}),{status:'not-current'});
  }
});
