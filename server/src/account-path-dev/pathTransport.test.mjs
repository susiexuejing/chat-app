import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevPathTransport} from './pathTransport.mjs';
const url='/ceshi/api/auth/v1/chat-path';
const headers={host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','sec-fetch-site':'same-origin',cookie:'synthetic fixture only','content-type':'application/json'};
const read={method:'GET',url,headers};
const note={id:'fixture',revision:1,note:'我的理解'};
const write={method:'POST',url:url+'/note',headers,rawBody:JSON.stringify(note)};
function harness(out='updated'){
  const seen=[];
  const auth={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
  const transport=createDevPathTransport({enabled:true,
    resolveExistingSession(cookie){seen.push(['resolve',cookie]);return cookie===headers.cookie?auth:null;},
    store:{listPaths(value){seen.push(['list',value]);return {status:'signed-in',records:[]};},
      editNote(value,input){seen.push(['edit',value,input]);return {status:out,...(out==='updated'?{revision:2}:{})};},
      unlinkObservation(value,input){seen.push(['unlink',value,input]);return out==='not-current'
        ?{status:'not-current'}:{status:'unlinked',revision:2};}}
  });
  return {transport,seen,auth};
}
test('disabled and unverified ingress remain closed',async()=>{
  const {transport,seen}=harness();
  assert.equal((await createDevPathTransport()(read,true)).http,404);
  assert.equal((await transport({...read,headers:{...read.headers,'x-trusted':'1'}})).http,404);
  assert.equal((await transport({...read,url:url+'/record'},true)).http,404);
  assert.equal((await transport({...read,headers:{...read.headers,host:'ceshi.douhaoyu.cn'}},true)).http,404);
  assert.equal(seen.length,0);
});
test('read returns only service output and no session/caching headers',async()=>{
  const {transport,seen,auth}=harness();
  const r=await transport(read,true);
  assert.equal(r.http,200);
  assert.deepEqual(r.body,{status:'signed-in',records:[]});
  assert.equal(r.headers['Cache-Control'],'no-store');
  assert.equal(r.headers['Set-Cookie'],undefined);
  assert.deepEqual(seen,[['resolve',headers.cookie],['list',auth]]);
});
test('wrong origin or extra account fields are rejected before any access',async()=>{
  const {transport,seen}=harness();
  assert.equal((await transport({...write,headers:{...headers,origin:'https://example.test'}},true)).http,403);
  assert.equal((await transport({...write,headers:{...headers,origin:undefined}},true)).http,403);
  assert.equal((await transport({...write,rawBody:JSON.stringify({...note,accountId:'injected'})},true)).http,400);
  assert.equal((await transport({...write,rawBody:'字'.repeat(4097)},true)).http,400);
  assert.equal(seen.length,0);
});
test('invalid cookie and stale edit are generic with no identity disclosure',async()=>{
  const {transport,seen,auth}=harness('not-current');
  assert.equal((await transport({...read,headers:{...headers,cookie:undefined}},true)).http,401);
  assert.equal((await transport({...read,headers:{...headers,cookie:'invalid'}},true)).http,401);
  const edited=await transport(write,true);
  assert.equal(edited.http,409);
  assert.deepEqual(edited.body,{status:'not-current'});
  assert.deepEqual(seen.at(-1),['edit',auth,note]);
});

test('unlink is a same-origin authenticated action; extra fields cannot change ownership or delete',async()=>{
  const {transport,seen,auth}=harness();
  const action={id:'fixture',revision:1};
  const req={...write,url:url+'/unlink',rawBody:JSON.stringify(action)};
  assert.equal((await transport(req,false)).http,404);
  assert.equal((await transport({...req,url:url+'/unlink?force=true'},true)).http,404);
  assert.equal((await transport({...req,method:'DELETE'},true)).http,404);
  assert.equal((await transport({...req,headers:{...headers,origin:undefined}},true)).http,403);
  assert.equal((await transport({...req,rawBody:JSON.stringify({...action,delete:true})},true)).http,400);
  assert.equal(seen.length,0);
  assert.equal((await transport({...req,headers:{...headers,cookie:'invalid'}},true)).http,401);
  const done=await transport(req,true);
  assert.deepEqual(done.body,{status:'unlinked',revision:2});
  assert.equal(done.headers['Cache-Control'],'no-store');
  assert.deepEqual(seen.at(-1),['unlink',auth,action]);
  const missing=await harness('not-current').transport(req,true);
  assert.deepEqual([missing.http,missing.body],[409,{status:'not-current'}]);
});
