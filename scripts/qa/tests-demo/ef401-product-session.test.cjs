'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {readProductSession, signOutProductSession} = require('../../../client/features/product-entry/productSession');
const signal = () => new AbortController().signal;
const fake = ({status=200, body={}, origin='https://dev.douhaoyu.cn'} = {}) => {
  const calls = [];
  return { location:{origin}, calls, fetch:async (path,args)=>{
    calls.push({path,args});
    return {status,ok:status===200,json:async()=>body};
  }};
};

test('only explicit server confirmation unlocks signed-in view', async () => {
  const invalid = fake({body:{status:'try-again'}});
  const missing = fake({status:404});
  const expired = fake({status:401, body:{status:'login-required'}});
  const signed = fake({body:{status:'signed-in',displayName:'逗号鱼 · F-A1B2C3D4'}});
  assert.deepEqual(await readProductSession(invalid, signal()), {status:'unavailable'});
  assert.deepEqual(await readProductSession(missing, signal()), {status:'unavailable'});
  assert.deepEqual(await readProductSession(expired, signal()), {status:'signed-out'});
  assert.deepEqual(await readProductSession(signed, signal()), {status:'signed-in',displayName:'逗号鱼 · F-A1B2C3D4'});
  assert.deepEqual(signed.calls.map(({path,args})=>[path,args.method,args.credentials,args.cache,args.redirect]),
    [['/ceshi/api/auth/v1/session','GET','same-origin','no-store','error']]);
});

test('supports the previous status-only server and never renders a raw account ID or phone', async () => {
  for (const unsafe of [undefined,'18912345678','00000000-0000-4000-8000-000000000001','<script>']) {
    const previous = fake({body:{status:'signed-in',displayName:unsafe,accountId:'not returned'}});
    assert.deepEqual(await readProductSession(previous,signal()),{status:'signed-in',displayName:null});
  }
});

test('does not probe or mutate another origin or act after cancellation', async () => {
  const foreign = fake({origin:'https://douhaoyu.cn',body:{status:'signed-in'}});
  const aborted = new AbortController();
  aborted.abort();
  assert.deepEqual(await readProductSession(foreign,signal()),{status:'unavailable'});
  assert.equal(await signOutProductSession(foreign,signal()),false);
  assert.deepEqual(await readProductSession(foreign,aborted.signal),{status:'unavailable'});
  assert.equal(foreign.calls.length,0);
});

test('logout requires a confirmed signed-out response, using the existing same-origin endpoint', async () => {
  const failure = fake({status:403,body:{status:'signed-out'}});
  const success = fake({body:{status:'signed-out'}});
  assert.equal(await signOutProductSession(failure,signal()),false);
  assert.equal(await signOutProductSession(success,signal()),true);
  assert.deepEqual(success.calls.map(({path,args})=>[path,args.method,args.credentials,args.cache,args.body]),
    [['/ceshi/api/auth/v1/logout','POST','same-origin','no-store','{}']]);
});
