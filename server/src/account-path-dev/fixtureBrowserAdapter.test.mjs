import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountPathRehearsalClient} from '../../../client/features/account-path-dev/accountPathRehearsalClient.mjs';
const dev={enabled:true,environment:'DEV',origin:'https://dev.douhaoyu.cn'};
const id='6af5b861-5ace-4ba5-90aa-c19454a4ca04';
test('off by default, wrong host or arbitrary user text does not send a request',async()=>{
  for (const opts of [{},{...dev,origin:'https://chat.douhaoyu.cn'},{...dev,environment:'production'}]) {
    const c=createAccountPathRehearsalClient({...opts,request:()=>assert.fail('unexpected request')});
    assert.deepEqual(await c.list(),{status:'not-available'});
  }
  const c=createAccountPathRehearsalClient({...dev,request:()=>assert.fail('unexpected request')});
  assert.deepEqual(await c.sendFixture('真实聊天',id),{status:'invalid-request'});
});
test('fixture uses the existing same-origin path scope and only anchors its own response',async()=>{
  const c=createAccountPathRehearsalClient({...dev,request:async (path,options)=>{
    assert.equal(path,'/ceshi/api/auth/v1/chat-path/rehearse');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.redirect,'error');
    assert.deepEqual(JSON.parse(options.body),{requestId:id,text:'今天好累。',consent:true});
    return {ok:true,json:async()=>({status:'complete',requestId:id,reply:'听起来今天挺累的。',hint:{anchor:'other'}})};
  }});
  assert.deepEqual(await c.sendFixture('tired',id),{status:'complete',requestId:id,reply:'听起来今天挺累的。',hint:null});
});
test('an expired login is surfaced without response contents, existing summaries stay separated',async()=>{
  const expired=createAccountPathRehearsalClient({...dev,request:async()=>({ok:false,status:401,json:()=>assert.fail('never inspect error body')})});
  assert.deepEqual(await expired.list(),{status:'login-required'});
  const row={id,createdAt:'2026-12-11T10:45:00.000Z',note:'',unlinked:false,revision:1,summary:{event:'事',response:'反应',followThrough:null}};
  const valid=createAccountPathRehearsalClient({...dev,request:async (_path,o)=>{
    assert.equal(o.cache,'no-store');
    return {ok:true,json:async()=>({status:'signed-in',records:[{...row,accountId:'private',excerpt:'raw'}]})};
  }});
  assert.deepEqual(await valid.list(),{status:'signed-in',records:[row]});
});
