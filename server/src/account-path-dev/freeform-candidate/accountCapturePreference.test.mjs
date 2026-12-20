import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountCapturePreference as factory} from './accountCapturePreference.mjs';
const a={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
const form=options=>factory({enabled:true,environment:'DEV',...options});
test('does not open in production or without an explicit switch',()=>{
 const db={query(){}};
 assert.equal(form({db,environment:'PROD'}),undefined);
 assert.equal(form({db,enabled:false}),undefined);
});
test('read and explicit on/off use the active existing fixture and return only the boolean',async()=>{
 const seen=[];
 const c=form({db:{query:async(sql,args)=>{seen.push({sql,args});return {rows:[{capture_enabled:args[2]??false,account_id:'private'}]};}}});
 assert.deepEqual(await c.read(a),{status:'ready',captureEnabled:false});
 assert.deepEqual(await c.set(a,true),{status:'ready',captureEnabled:true});
 assert.deepEqual(await c.set(a,false),{status:'ready',captureEnabled:false});
 for(const {sql,args} of seen){
  assert.match(sql,/s\.browser_digest=\$1 AND s\.token_digest=\$2/);
  assert.match(sql,/f\.expires_at>clock_timestamp/);
  assert.doesNotMatch(sql,/\b(?:INSERT|DELETE|GRANT)\b/);
  assert.deepEqual(args.slice(0,2),[a.browserDigest,a.sessionDigest]);
 }
 assert.match(seen[1].sql,/FOR UPDATE OF s/);
});
test('no query for anonymous, rejected boolean or cancelled; cannot create a missing preference',async()=>{
 let calls=0;
 const c=form({db:{query:async()=>{calls++;return {rows:[]};}}});
 assert.deepEqual(await c.set({},true),{status:'login-required'});
 assert.deepEqual(await c.set(a,'true'),{status:'invalid-request'});
 assert.deepEqual(await c.set(a,true,AbortSignal.abort()),{status:'try-again'});
 assert.equal(calls,0);
 assert.deepEqual(await c.set(a,true),{status:'not-current'});
 assert.equal(calls,1);
});
