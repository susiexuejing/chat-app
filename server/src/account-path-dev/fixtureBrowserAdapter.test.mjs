import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountPathRehearsalClient,createBrowserAccountPathRehearsal} from '../../../client/features/account-path-dev/accountPathRehearsalClient.js';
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

test('explicit browser edits and unlink use the current revision and omit extra fields',async()=>{
  const calls=[];
  const c=createAccountPathRehearsalClient({...dev,request:async(path,o)=>{
    calls.push([path,JSON.parse(o.body),o.credentials,o.cache,o.redirect]);
    return {ok:true,json:async()=>({status:path.endsWith('/note')?'updated':'unlinked',revision:calls.length+1,accountId:'never expose'})};
  }});
  assert.deepEqual(await c.editNote({id,revision:1,note:'下次问清楚。',accountId:'ignored'}),{status:'updated',revision:2});
  assert.deepEqual(await c.unlink({id,revision:2,delete:true}),{status:'unlinked',revision:3});
  assert.deepEqual(calls,[
    ['/ceshi/api/auth/v1/chat-path/note',{id,revision:1,note:'下次问清楚。'},'same-origin','no-store','error'],
    ['/ceshi/api/auth/v1/chat-path/unlink',{id,revision:2},'same-origin','no-store','error'],
  ]);
});
test('closed and invalid path edits make no request; stale state is not retried',async()=>{
  const rejectRequest=()=>assert.fail('unexpected request');
  const closed=createAccountPathRehearsalClient({request:rejectRequest});
  assert.deepEqual(await closed.unlink({id,revision:1}),{status:'not-available'});
  const invalid=createAccountPathRehearsalClient({...dev,request:rejectRequest});
  assert.deepEqual(await invalid.editNote({id,revision:1,note:'字'.repeat(501)}),{status:'invalid-request'});
  assert.deepEqual(await invalid.unlink({id,revision:2147483647}),{status:'invalid-request'});
  let calls=0;
  const stale=createAccountPathRehearsalClient({...dev,request:async()=>{
    calls++; return {ok:false,status:409,json:()=>assert.fail('never inspect error body')};
  }});
  assert.deepEqual(await stale.editNote({id,revision:1,note:''}),{status:'not-current'});
  assert.equal(calls,1);
});

test('browser transport stays closed outside the approved DEV origin',async()=>{
  const browser={location:{origin:'https://chat.douhaoyu.cn'},fetch:()=>assert.fail('outside DEV')};
  const client=createBrowserAccountPathRehearsal({enabled:true,environment:'DEV',browser});
  assert.deepEqual(await client.list(),{status:'not-available'});
  const ready=createBrowserAccountPathRehearsal({enabled:true,environment:'DEV',browser:{
    location:{origin:'https://dev.douhaoyu.cn'},fetch:(path,options)=>{
      assert.equal(path,'/ceshi/api/auth/v1/chat-path'); assert.equal(options.credentials,'same-origin');
      return {ok:false,status:401};
    },
  }});
  assert.deepEqual(await ready.list(),{status:'login-required'});
});

test('a successful reply does not conceal a failed path write',async()=>{
  let calls=0;
  const c=createAccountPathRehearsalClient({...dev,request:async()=>{
    calls++;
    return {ok:true,json:async()=>({status:'complete',requestId:id,reply:'我听到了。',hint:null,pathStatus:'not-saved'})};
  }});
  assert.deepEqual(await c.sendFixture('meeting',id),{status:'complete',requestId:id,reply:'我听到了。',hint:null,pathStatus:'not-saved'});
  assert.equal(calls,1);
});
