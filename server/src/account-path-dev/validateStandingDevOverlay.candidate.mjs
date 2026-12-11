// Run only against a deliberately assembled source overlay in a local temp tree.
// This uses a private Unix listener, made-up cookies, and an in-memory path store.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer,request} from 'node:http';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {composeQuizAndPath} from './accountDispatch.candidate.mjs';
import {createDevPathTransport} from './pathTransport.mjs';

const source=resolve(process.argv[2]??'/not-valid');
assert.match(source,/^\/tmp\/ef399-overlay-qa\.[A-Za-z0-9]{8}\/overlay$/);
const file=(p)=>import(pathToFileURL(join(source,p)));
const {createRequestHandler}=await file('src/quiz-public/unix-http.mjs');
const {createOfflineQuizAccount}=await file('qa/ef394-pnvs-offline/quiz-account.mjs');
const {readDevAccountCredentials,createDevAccountTransport}=await file('qa/ef394-pnvs-offline/quiz-http-offline.mjs');
const noCall=()=>assert.fail('fixture triggered an unexpected external call');
const browserKey=Buffer.alloc(32,2),sessionKey=Buffer.alloc(32,3);
let resolver, calls=0, enabled=false, edit=0, unlink=0;
const quiz=createOfflineQuizAccount({db:{query:noCall},preflight:noCall,
  provider:{send:noCall,verify:noCall},runId:'ef399-local-overlay',releaseId:'f'.repeat(64),
  phoneKey:Buffer.alloc(32,1),browserKey,sessionKey,accountKey:Buffer.alloc(32,4),
  score:noCall,storage:'devAccount',bankRevision:'a'.repeat(64),consentVersion:'dev-qa-overlay',
  onCredentialsResolver:f=>{resolver=f;}});
const quizDispatch=createDevAccountTransport({service:quiz,enabled:true});
const authCookie=(session)=>'__Secure-ef_ceshi_real_bind='+('b'.repeat(64))+'; __Secure-ef_ceshi_real_session='+session;
const digest=(key,domain,val)=>createHmac('sha256',key).update(domain+'\0').update(val).digest('hex');
const authFor=(session)=>({browserDigest:digest(browserKey,'ef-quiz-dev-browser','b'.repeat(64)),
  sessionDigest:digest(sessionKey,'ef-quiz-session',session)});
const first='c'.repeat(64), rotated='d'.repeat(64), noneligible='e'.repeat(64);
let active=first;
const flags=(auth)=>auth?.browserDigest===authFor(active).browserDigest && auth.sessionDigest===authFor(active).sessionDigest;
const pathDispatch=createDevPathTransport({enabled:true,
  resolveExistingSession:c=>resolver(readDevAccountCredentials(c)??{}),
  authorizeFixtureAccount:flags,
  store:{async listPaths(auth){assert.ok(flags(auth));calls++;return {status:'signed-in',records:[]};},
    async editNote(auth,data){assert.ok(flags(auth));assert.equal(data.note,'测试备注');edit++;return {status:'updated',revision:2};},
    async unlinkObservation(auth){assert.ok(flags(auth));unlink++;return {status:'unlinked',revision:3};}},
});
const on=composeQuizAndPath({dispatchQuiz:quizDispatch,dispatchPath:pathDispatch,enablePath:true});
const off=composeQuizAndPath({dispatchQuiz:quizDispatch});
const dir=await mkdtemp(join(tmpdir(),'ef399-sockqa.'));
const socketPath=join(dir,'s');
const server=createServer(createRequestHandler({allowed:()=>true,dispatch:(...args)=>(enabled?on:off)(...args)}));
try{
  server.listen(socketPath);await once(server,'listening');
  const base='/ceshi/api/auth/v1/';
  const api=(where,{cookie,method='GET',body}={})=>new Promise((done,fail)=>{
    const headers={host:'dev.douhaoyu.cn'};
    if(cookie)headers.cookie=cookie;
    let serialized;
    if(body!==undefined){serialized=JSON.stringify(body);Object.assign(headers,{origin:'https://dev.douhaoyu.cn',
      'content-type':'application/json','content-length':Buffer.byteLength(serialized)});}
    const req=request({socketPath,path:base+where,method,headers,agent:false},res=>{
      let bytes='';res.setEncoding('utf8');res.on('error',fail);res.on('data',c=>{bytes+=c});
      res.on('end',()=>{try{done([res.statusCode,JSON.parse(bytes).status])}catch(e){fail(e)}});
    });req.on('error',fail);req.end(serialized);
  });
  for(const route of ['result','kindness-result']) assert.deepEqual(await api(route),[401,'login-required']);
  assert.deepEqual(await api('chat-path',{cookie:authCookie(first)}),[404,'not-found']);
  enabled=true;
  assert.deepEqual(await api('chat-path'),[401,'login-required']);
  assert.deepEqual(await api('chat-path',{cookie:authCookie(first)+'; '+authCookie(first)}),[401,'login-required']);
  assert.deepEqual(await api('chat-path',{cookie:authCookie(noneligible)}),[404,'not-found']);
  assert.deepEqual(await api('chat-path',{cookie:authCookie(first)}),[200,'signed-in']);
  assert.equal(calls,1);
  const id='84be0c7a-e643-4c8e-8e32-f9cd3808ed3a';
  assert.deepEqual(await api('chat-path/note',{cookie:authCookie(first),method:'POST',body:{id,note:'测试备注',revision:1}}),[200,'updated']);
  assert.deepEqual(await api('chat-path/unlink',{cookie:authCookie(first),method:'POST',body:{id,revision:2}}),[200,'unlinked']);
  assert.equal(edit,1);assert.equal(unlink,1);
  active=rotated;
  assert.deepEqual(await api('chat-path',{cookie:authCookie(first)}),[404,'not-found']);
  assert.deepEqual(await api('chat-path',{cookie:authCookie(rotated)}),[200,'signed-in']);
  assert.deepEqual(await api('chat-path/rehearse',{method:'POST',cookie:authCookie(rotated),body:{}}),[404,'not-found']);
  for(const route of ['result','kindness-result']) assert.deepEqual(await api(route),[401,'login-required']);
  console.log('EF399_EXACT_PRIVATE_OVERLAY_HTTP_PASS');
}finally{
  if(server.listening)await new Promise((done,fail)=>server.close(e=>e?fail(e):done()));
  await rm(dir,{recursive:true,force:true});
}
