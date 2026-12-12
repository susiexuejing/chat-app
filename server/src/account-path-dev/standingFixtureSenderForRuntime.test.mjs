import test from 'node:test';
import assert from 'node:assert/strict';
import {createStandingFixtureSenderForRuntime} from './standingFixtureSenderForRuntime.candidate.mjs';

test('standing runtime stays closed without two explicit flags and the fixed systemd credential mount',async()=>{
  const db={query:()=>assert.fail('no boot query')};
  for(const [standing,env] of [[false,{EF399_DEV_ACCOUNT_PATH:'1',EF399_DEV_ACCOUNT_PATH_SEND:'1'}],
    [true,{}],[true,{EF399_DEV_ACCOUNT_PATH:'1'}],
    [true,{EF399_DEV_ACCOUNT_PATH:'1',EF399_DEV_ACCOUNT_PATH_SEND:'1',CREDENTIALS_DIRECTORY:'/tmp/fixture-not-a-runtime-mount'}]]){
    assert.equal(await createStandingFixtureSenderForRuntime({standing,env,db}),undefined);
  }
});
