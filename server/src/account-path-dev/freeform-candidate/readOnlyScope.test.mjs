import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareReadOnlyScope} from './readOnlyScope.mjs';
const owner='aaaabbbb-1111-4111-8111-111111111111';
const b='b'.repeat(64), sa='a'.repeat(64), sb='c'.repeat(64);
const initial=Date.parse('2026-12-29T02:00:00.000Z'),until='2026-12-31T02:00:00.000Z';
function fixture(){
 let t=initial, rightRole=true, valid=true;
 const db={async query(sql,args){
  if(!args)return {rows:[{ready:rightRole}]};
  assert.match(sql,/s\.account_id=\$3::uuid/);assert.match(sql,/s\.expires_at>clock_timestamp/);
  assert.equal(args[2],owner);assert.equal(args[3],until);
  return {rows:args[0]===b&&args[1]===sa&&valid?[{id:owner}]:[]};
 }};
 return {opts:{dev:true,enabled:true,db,owner,until,now:()=>t},role:v=>rightRole=v,expiry:v=>t=v,logout:()=>valid=false};
}
test('existing live session plus explicit scoped owner; no supplied owner can change the result',async()=>{
 const {opts,logout}=fixture();const resolve=await prepareReadOnlyScope(opts);
 assert.deepEqual(await resolve({browserDigest:b,sessionDigest:sa,owner:'other'}),{id:owner});
 assert.equal(await resolve({browserDigest:b,sessionDigest:sb,owner}),null);
 logout();assert.equal(await resolve({browserDigest:b,sessionDigest:sa}),null);
});
test('strict opt-in only, bounded authorization period and correct DEV DB identity',async()=>{
 const {opts,role,expiry}=fixture();
 assert.equal(await prepareReadOnlyScope({...opts,enabled:false}),null);
 assert.equal(await prepareReadOnlyScope({...opts,dev:false}),null);
 assert.equal(await prepareReadOnlyScope({...opts,owner:'*'}),null);
 assert.equal(await prepareReadOnlyScope({...opts,until:'2026-12-31T02:00:01.000Z'}),null);
 role(false);assert.equal(await prepareReadOnlyScope(opts),null);
 role(true);const resolve=await prepareReadOnlyScope(opts);expiry(Date.parse(until));
 assert.equal(await resolve({browserDigest:b,sessionDigest:sa}),null);
});
