import test from 'node:test';
import assert from 'node:assert/strict';
import {createSaveDatedMeeting as make} from './saveDatedMeeting.mjs';
const session={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
const args={requestId:'00000000-0000-4000-8000-000000000001',eventDay:'2026-12-18',eventKey:'meeting',raw:'do not store'};
function setup(rows){
 const calls=[];
 const save=make(work=>work({query:async(sql,values)=>{calls.push({sql,values});return {rows:rows.shift()??[]};}}));
 return {save,calls};
}
test('inserts only date and structured summary for authenticated opted-in owner',async()=>{
 const {save,calls}=setup([[{account_id:'A'}],[],[],[{id:'new'}]]);
 assert.deepEqual(await save(session,args),{status:'saved',id:'new'});
 assert.equal(calls[3].values[0],'A');
 assert.equal(calls[3].values[4],args.eventDay);
 assert.doesNotMatch(JSON.stringify(calls[3].values),/do not store/);
});
test('possible prior event, missing active owner, and invalid date do not insert',async()=>{
 const d=setup([[{account_id:'A'}],[{id:'existing',request_id:'other'}]]);
 assert.equal((await d.save(session,args)).status,'not-current');assert.equal(d.calls.length,2);
 const off=setup([[]]);assert.equal((await off.save(session,args)).status,'not-current');assert.equal(off.calls.length,1);
 assert.equal((await off.save(session,{...args,eventDay:'2026-02-30'})).status,'invalid-request');assert.equal(off.calls.length,1);
});

test('light hint uses server-owned same reaction on an independent earlier day and stays attached to this request',async()=>{
 const {save,calls}=setup([[{account_id:'A'}],[],[{id:'older'}],[{id:'new'}]]);
 assert.deepEqual(await save(session,args),{status:'saved',id:'new',hintAnchor:args.requestId});
 const prior=calls[2];
 assert.deepEqual(prior.values,['A',args.eventDay,args.eventKey]);
 for(const guard of ['account_id=$1','event_day<$2','unlinked_at IS NULL','corrected_fact IS NULL','questioned-own-words'])
   assert.ok(prior.sql.includes(guard));
});
