import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevSmsLeaseProvider} from './dev-sms-lease.mjs';
function fixture(){
  let now=5_000, active=true, usable=true, fail=false, loads=0;
  const calls=[];
  const w=createDevSmsLeaseProvider({
    now:()=>now,isActive:()=>active,
    readLease:async()=>{loads++;if(!usable)throw Error('credential store unavailable');return {expiresAt:now+60_000,credentials:{generation:loads}};},
    createProvider:({generation})=>({
      async send(){calls.push(['send',generation]);if(fail)throw Error('unknown provider outcome');return {status:'accepted'};},
      async verify(){calls.push(['verify',generation]);return {status:'pass'};},
    })
  });
  return {w,calls,loads:()=>loads,setTime:t=>now=t,disable:()=>active=false,
    failSource:()=>usable=false,failProvider:()=>fail=true};
}
test('refresh is on demand; parallel operations share one credential read',async()=>{
  const f=fixture();assert.equal(f.loads(),0);
  await Promise.all([f.w.send({}),f.w.verify({})]);
  assert.equal(f.loads(),1);
  assert.deepEqual(f.calls,[['send',1],['verify',1]]);
});
test('refresh near expiration, retain no stale credential on source failure',async()=>{
  const f=fixture();
  await f.w.send({});
  f.setTime(35_000);
  assert.equal((await f.w.verify({})).status,'pass');
  assert.equal(f.calls.at(-1)[1],2);
  f.setTime(65_000); f.failSource();
  assert.equal((await f.w.send({})).status,'not-verified');
  assert.equal(f.calls.length,2);
});
test('inactive refuses before reading a credential or calling a vendor',async()=>{
  const f=fixture();f.disable();
  assert.equal((await f.w.send({})).status,'not-verified');
  assert.equal(f.loads(),0);assert.equal(f.calls.length,0);
});
test('invalid or short credential lifetimes cannot initialize a provider',async()=>{
  const w=createDevSmsLeaseProvider({
    now:()=>1_000,isActive:()=>true,
    readLease:async()=>({expiresAt:31_000,credentials:{fixture:true}}),
    createProvider:()=>assert.fail('unsafe credential lifetime'),
  });
  assert.equal((await w.send({})).status,'not-verified');
});
test('provider uncertainty does not retry or refresh for the failed request',async()=>{
  const f=fixture();f.failProvider();
  assert.equal((await f.w.send({})).status,'not-verified');
  assert.equal(f.loads(),1);assert.deepEqual(f.calls,[['send',1]]);
});
