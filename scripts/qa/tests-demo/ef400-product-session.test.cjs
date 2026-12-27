'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {readProductSession} = require('../../../client/features/account-freeform-candidate/productSession.js');
const signal = () => new AbortController().signal;
const response = (status, data) => ({status,json:async()=>data});
const browser = fetch => ({location:{origin:'https://dev.douhaoyu.cn'},fetch});

test('reads only server-verified session state over same-origin without cache', async () => {
  const active = signal();
  const actual = await readProductSession(browser(async (url, opts) => {
    assert.equal(url,'/ceshi/api/auth/v1/session');
    assert.deepEqual(opts,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:active});
    return response(200,{status:'signed-in'});
  }),active);
  assert.equal(actual,'signed-in');
});
test('treats 401 as signed out without parsing a body, and failure as unknown', async () => {
  assert.equal(await readProductSession(browser(async()=>({status:401,json:()=>assert.fail()})),signal()),'signed-out');
  for (const status of [403,404,500,503]) {
    assert.equal(await readProductSession(browser(async()=>response(status,{status:'signed-in'})),signal()),'unavailable');
  }
  assert.equal(await readProductSession(browser(async()=>response(200,{status:'ready'})),signal()),'unavailable');
  assert.equal(await readProductSession(browser(async()=>{throw new Error('offline')}),signal()),'unavailable');
});
test('does not read a session on another origin or after cancellation', async () => {
  const other = {location:{origin:'https://douhaoyu.cn'},fetch:()=>assert.fail('unexpected fetch')};
  assert.equal(await readProductSession(other,signal()),'unavailable');
  const controller=new AbortController();
  assert.equal(await readProductSession(browser(async()=>{controller.abort();return response(200,{status:'signed-in'});}),controller.signal),'unavailable');
});
