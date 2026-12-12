import test from 'node:test';
import assert from 'node:assert/strict';
import {createConfiguredStandingFixtureSender} from './configuredStandingFixtureSender.candidate.mjs';

test('credential reference is not looked up when disabled or outside DEV',async()=>{
  const base={enabled:true,environment:'DEV',loadModelCredential:()=>assert.fail('must stay closed'),
    armFile:'/unused',claimDir:'/unused',onUsage:()=>{}};
  for(const opt of [{enabled:false},{environment:'production'},{onUsage:undefined},{armFile:null}])
    assert.equal(await createConfiguredStandingFixtureSender({...base,...opt}),undefined);
});

test('only the named server-side reference can open the configured candidate, never contact provider on boot',async()=>{
  let names=[];
  const base={enabled:true,environment:'DEV',db:{query:()=>assert.fail('no DB query on boot')},
    armFile:'/unused',claimDir:'/unused',onUsage:()=>{},request:()=>assert.fail('no provider request on boot')};
  for(const value of [undefined,'','bad\nvalue','x'.repeat(513)]){
    assert.equal(await createConfiguredStandingFixtureSender({...base,loadModelCredential:name=>(names.push(name),value)}),undefined);
  }
  assert.equal(typeof await createConfiguredStandingFixtureSender({...base,
    loadModelCredential:name=>(names.push(name),'placeholder-for-isolated-test')}),'function');
  assert.deepEqual(names,Array(5).fill('ef399-bailian-dev'));
});
