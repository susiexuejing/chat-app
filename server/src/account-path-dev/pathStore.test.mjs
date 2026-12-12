import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevPathStore,FIRST_PATTERN} from './pathStore.mjs';

const credentials={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
const requestId='6af5b861-5ace-4ba5-90aa-c19454a4ca04';
const priorId='60cd7834-7028-40d6-b280-60b1e98d4ce2';
const id='001ed9d7-2b12-4426-9a3e-2cb1baef765a';
const summary={context:'extra-task-assigned',reaction:'took-on-extra-work',followThrough:null};
const input={requestId,patternKey:FIRST_PATTERN,summary,priorId};
const make=(produce)=>{
  const calls=[];
  const store=createDevPathStore({query(sql,values){calls.push({sql,values}); return produce();}});
  return {store,calls};
};

test('never queries without both server-derived digests; anonymous browser guest is not accepted',async()=>{
  const {store,calls}=make(()=>{throw Error('unexpected');});
  assert.equal((await store.listPaths({accountId:id})).status,'login-required');
  assert.equal((await store.recordObservation({browserDigest:credentials.browserDigest},input)).status,'login-required');
  assert.equal((await store.editNote({sessionDigest:credentials.sessionDigest},{id,note:'一条'})).status,'login-required');
  assert.equal(calls.length,0);
});
test('recording uses the active session, own prior record, stable retry digest and anchor',async()=>{
  const {store,calls}=make(()=>({rows:[{authorized:true,path_enabled:true,id,prior_id:priorId}]}));
  const got=await store.recordObservation(credentials,{...input,accountId:'ignored'});
  const retry=await store.recordObservation(credentials,input);
  assert.deepEqual(got,{status:'saved',id,priorId,hintAnchor:requestId});
  assert.deepEqual(got,retry);
  assert.deepEqual(calls[0].values,calls[1].values);
  assert.deepEqual(calls[0].values.slice(0,6),[credentials.browserDigest,credentials.sessionDigest,requestId,FIRST_PATTERN,JSON.stringify(summary),priorId]);
  assert.match(calls[0].values[6],/^[a-f0-9]{64}$/);
  assert.match(calls[0].sql,/token_digest=\$2 AND expires_at > clock_timestamp\(\) FOR UPDATE/);
  assert.match(calls[0].sql,/o\.account_id=p\.account_id[\s\S]*p\.pattern_key=\$4/);
  assert.match(calls[0].sql,/ON CONFLICT \(account_id,request_id\)[\s\S]*existing.payload_digest=EXCLUDED.payload_digest/);
});
test('no linked own prior means no hint; conflicting replay does not replace the old entry',async()=>{
  const safe=make(()=>({rows:[{authorized:true,path_enabled:true,id,prior_id:null}]}));
  assert.equal((await safe.store.recordObservation(credentials,input)).hintAnchor,null);
  const conflicted=make(()=>({rows:[{authorized:true,path_enabled:true,id:null}]}));
  assert.deepEqual(await conflicted.store.recordObservation(credentials,input),{status:'conflict'});
});
test('validates coded summaries, request ID and supported observation before any write',async()=>{
  const {store,calls}=make(()=>{throw Error('unexpected');});
  for(const inputPatch of [{summary:{...summary,raw:'不可保存'}},{patternKey:'unreviewed'},{requestId:'fake'},{priorId:'fake'},{summary:{...summary,context:'\u0000'}}]){
    assert.equal((await store.recordObservation(credentials,{...input,...inputPatch})).status,'invalid-request');
  }
  assert.equal(calls.length,0);
});
test('reload reads only session account rows and strips internal identity fields',async()=>{
  const {store,calls}=make(()=>({rows:[{id,summary,note:'我的理解',revision:2,created_at:'2026-12-11T01:00:00Z',account_id:'not public'}]}));
  assert.deepEqual(await store.listPaths(credentials),{status:'signed-in',patternKey:FIRST_PATTERN,
    records:[{id,summary:{event:'接到了一项原本不属于自己的任务。',response:'我先把额外的任务接了下来。',followThrough:null},note:'我的理解',revision:2,unlinked:false,createdAt:'2026-12-11T01:00:00.000Z'}]});
  assert.match(calls[0].sql,/account_id=s\.account_id AND pattern_key=\$3/);
  assert.deepEqual(await make(()=>({rows:[{id:null}]})).store.listPaths(credentials),{status:'signed-in',patternKey:FIRST_PATTERN,records:[]});
  assert.equal((await make(()=>({rows:[]})).store.listPaths(credentials)).status,'login-required');
});
test('edits are bounded by the owner and revision, and do not expose why another record was absent',async()=>{
  const {store,calls}=make(()=>({rows:[{authorized:true,revision:null}]}));
  assert.deepEqual(await store.editNote(credentials,{id,revision:1,note:'  我想再看看  '}),{status:'not-current'});
  assert.match(calls[0].sql,/p\.account_id=owner\.account_id AND p\.id=\$3::uuid AND p\.revision=\$4/);
  assert.deepEqual(calls[0].values,[credentials.browserDigest,credentials.sessionDigest,id,1,'我想再看看']);
  assert.equal((await store.editNote(credentials,{id,revision:0,note:'修订'})).status,'invalid-request');
  assert.equal(calls.length,1);
});
test('fails closed for expired sessions or database errors without echoing details',async()=>{
  const expired=make(()=>({rows:[{authorized:false}]}));
  assert.equal((await expired.store.recordObservation(credentials,input)).status,'login-required');
  assert.equal((await expired.store.editNote(credentials,{id,revision:1,note:''})).status,'login-required');
  const broken=make(()=>{throw Error('private DB connection details');});
  assert.deepEqual(await broken.store.recordObservation(credentials,input),{status:'try-again'});
  assert.deepEqual(await broken.store.listPaths(credentials),{status:'try-again'});
  assert.deepEqual(await broken.store.editNote(credentials,{id,revision:1,note:''}),{status:'try-again'});
});

test('default-off path permission blocks automatic recording without rejecting login',async()=>{
  const {store}=make(()=>({rows:[{authorized:true,path_enabled:false,id:null}]}));
  assert.deepEqual(await store.recordObservation(credentials,input),{status:'path-disabled'});
  assert.deepEqual(await store.continueObservation(credentials,{requestId,id,revision:1,summary:{...summary,followThrough:'asked-about-ownership'}}),{status:'path-disabled'});
});
