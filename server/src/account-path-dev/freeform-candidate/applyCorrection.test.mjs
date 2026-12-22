import test from 'node:test';
import assert from 'node:assert/strict';
import {createCorrectionService} from './applyCorrection.mjs';

const reference={eventDay:'2026-12-18',eventKey:'standup'};
const request={session:'a',completedReply:true,captureConfirmed:true,reference,replacementFact:'reply-received'};
const row={...reference,id:'original',revision:7,linkState:'linked',correctionState:'open'};
const noWrite={status:'not-current'};
function setup(matches=[row], newRevision=8) {
  const calls=[];
  const apply=createCorrectionService(async (session,work)=>{
    calls.push(['session',session]);
    if(session!=='a') return null;
    return work({
      readCorrectionMatches:async ref=>{calls.push(['read',ref]);return matches;},
      updateOriginalFact:async args=>{calls.push(['update',args]);return newRevision;}
    });
  });
  return {calls,apply};
}
test('passes the original ID, expected revision and event key to a single atomic fact-write boundary',async()=>{
  const {apply,calls}=setup();
  assert.deepEqual(await apply(request),{status:'updated',id:'original',revision:8});
  assert.deepEqual(calls,[['session','a'],['read',reference],['update',{id:'original',expectedRevision:7,...reference,replacementFact:'reply-received'}]]);
});
test('no database invocation when reply/capture is not confirmed or replacement unsupported',async()=>{
  const {apply,calls}=setup();
  for(const patch of [{completedReply:false},{captureConfirmed:false},{replacementFact:'unreviewed string'}]) assert.deepEqual(await apply({...request,...patch}),noWrite);
  assert.deepEqual(calls,[]);
});
test('unknown session does not reach any read or update',async()=>{
  const {apply,calls}=setup();
  assert.deepEqual(await apply({...request,session:'b'}),noWrite);
  assert.deepEqual(calls,[['session','b']]);
});
test('ambiguous matches skip update; stale write never reports success',async()=>{
  const ambiguous=setup([row,{...row,id:'other'}]);
  assert.deepEqual(await ambiguous.apply(request),noWrite);
  assert.equal(ambiguous.calls.length,2);
  const stale=setup([row],null);
  assert.deepEqual(await stale.apply(request),noWrite);
});
test('underlying database error is not exposed',async()=>{
  const apply=createCorrectionService(async()=>{throw new Error('private diagnostic');});
  assert.deepEqual(await apply(request),{status:'try-again'});
});
