import test from 'node:test';
import assert from 'node:assert/strict';
import {restrictToSyntheticDevPath} from './syntheticTurn.candidate.mjs';
const auth=Object.freeze({fixtureSession:true});
const request={requestId:'9abcef12-a111-4999-8abc-89b123e44411',text:'今天好累。',consent:true};
test('disabled and non-DEV environments never consult the cohort or call the turn',async()=>{
  const fail=()=>assert.fail('closed boundary');
  for (const [enabled,environment] of [[false,'DEV'],[true,'production'],[true,undefined]]) {
    const send=restrictToSyntheticDevPath({enabled,environment,isSyntheticAccount:fail,send:fail});
    assert.deepEqual(await send(auth,request),{status:'not-found'});
  }
});
test('only exact fictional prompts and a presently authorized synthetic account can reach send',async()=>{
  const trace=[];
  const f=restrictToSyntheticDevPath({enabled:true,environment:'DEV',
    isSyntheticAccount:async value=>(trace.push('cohort'),value===auth),
    send:async (owner,input)=>(trace.push([owner,input]),{status:'complete'}),
  });
  assert.deepEqual(await f(null,request),{status:'not-found'});
  assert.deepEqual(await f(auth,{...request,text:'今天好累。 (private context)'}),{status:'not-found'});
  assert.deepEqual(trace,[]);
  assert.deepEqual(await f({fixtureSession:true},{...request,isSyntheticAccount:true}),{status:'not-found'});
  assert.deepEqual(await f(auth,request),{status:'complete'});
  assert.deepEqual(trace,['cohort','cohort',[auth,request]]);
});
test('cohort errors fail closed and aborted approved calls never reach send',async()=>{
  const base={enabled:true,environment:'DEV',send:()=>assert.fail('should not send')};
  assert.deepEqual(await restrictToSyntheticDevPath({...base,isSyntheticAccount:()=>{throw Error('unavailable')}})(auth,request),{status:'not-found'});
  const ctl=new AbortController();ctl.abort();
  assert.deepEqual(await restrictToSyntheticDevPath({...base,isSyntheticAccount:async()=>true})(auth,request,ctl.signal),{status:'cancelled'});
});

test('fixture admission never substitutes for explicit send consent',async()=>{
  const send=restrictToSyntheticDevPath({enabled:true,environment:'DEV',
    isSyntheticAccount:async value=>value===auth,
    send:()=>assert.fail('provider not reached without explicit consent')});
  for(const consent of [undefined,false,1,'true']) {
    assert.deepEqual(await send(auth,{...request,consent}),{status:'consent-required'});
  }
  assert.deepEqual(await send({}, {...request,consent:false}),{status:'not-found'});
});
