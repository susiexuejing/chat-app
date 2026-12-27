import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {createOfflineQuizAccount} from '../../qa/ef394-pnvs-offline/quiz-account.mjs';
import {createDevAccountTransport,createOfflineQuizTransport} from '../../qa/ef394-pnvs-offline/quiz-http-offline.mjs';
import {createRequestHandler} from './unix-http.mjs';

const host='dev.douhaoyu.cn', path='/ceshi/api/auth/v1/session';
const bind='1'.repeat(64), session='2'.repeat(64);
const browserKey=Buffer.alloc(32,2), sessionKey=Buffer.alloc(32,4);
const digest=(key,domain,value)=>createHmac('sha256',key).update(domain+'\0'+value).digest('hex');
const validArgs=[digest(browserKey,'ef-quiz-dev-browser',bind),digest(sessionKey,'ef-quiz-session',session)];
const cookie=(b=bind,s=session)=>`__Secure-ef_ceshi_real_bind=${b}; __Secure-ef_ceshi_real_session=${s}`;

function fixture() {
  let expired=false, fail=false, queries=0;
  const no=()=>assert.fail('session status must not score, verify, reserve, or send');
  const service=createOfflineQuizAccount({storage:'devAccount',bankRevision:'d'.repeat(64),consentVersion:'dev-qa-test',
    db:{async query(sql,args){
      queries++;
      assert.equal(sql,'SELECT EXISTS (SELECT 1 FROM ef_quiz_account_dev.session WHERE browser_digest=$1 AND token_digest=$2 AND expires_at > clock_timestamp()) AS active');
      if(fail) throw new Error('do not leak DB details');
      return {rows:[{active:!expired && JSON.stringify(args)===JSON.stringify(validArgs)}]};
    }}, preflight:no,provider:{send:no,verify:no},runId:'synthetic-session-qa',releaseId:'a'.repeat(64),
    phoneKey:Buffer.alloc(32,1),browserKey,accountKey:Buffer.alloc(32,3),sessionKey,score:no});
  return {service, dispatch:createDevAccountTransport({enabled:true,service}),
    expire:()=>{expired=true;},fail:()=>{fail=true;},queries:()=>queries};
}

test('standing session status uses paired, current cookies and only the session table', async()=>{
  const f=fixture();
  const call=(extra={}, trusted=true)=>f.dispatch({method:'GET',path,headers:{host,...extra}},trusted);
  const anonymous=await call();
  assert.equal(anonymous.http,401);
  assert.deepEqual(anonymous.body,{status:'login-required'});
  assert.equal(f.queries(),0);
  const signed=await call({cookie:cookie()});
  assert.equal(signed.http,200);
  assert.deepEqual(signed.body,{status:'signed-in'});
  assert.equal(signed.headers['Cache-Control'],'no-store');
  assert.equal(signed.headers['Set-Cookie'],undefined);
  assert.equal((await call({cookie:cookie('3'.repeat(64))})).http,401);
  assert.equal((await call({cookie:cookie()+'; '+cookie()})).http,400);
  assert.equal((await call({cookie:cookie(),'sec-fetch-site':'cross-site'})).http,403);
  assert.equal((await call({cookie:cookie()},false)).http,404);
  f.expire();
  assert.deepEqual((await call({cookie:cookie()})).body,{status:'login-required'});
  f.fail();
  const unavailable=await call({cookie:cookie()});
  assert.equal(unavailable.http,503);
  assert.deepEqual(unavailable.body,{status:'try-again'});
  assert.equal((await createOfflineQuizTransport({enabled:true,service:f.service})({
    method:'GET',path:'/ceshi/api/v1/quiz-account/session',headers:{host}},true)).http,404);
});

test('Unix ingress handler admits the exact session GET and exposes no data',async()=>{
  const f=fixture();
  const handler=createRequestHandler({allowed:()=>true,dispatch:f.dispatch});
  const call=(options={})=>new Promise(resolve=>{
    const headers={host,...options.headers};
    const req=Object.assign(Readable.from([]), {
      socket:{},url:options.url??path,method:options.method??'GET', headers,
      rawHeaders:Object.entries(headers).flat()
    });
    let status,out;
    handler(req,{writeHead(code,responseHeaders){status=code;out=responseHeaders;},
      end(body){resolve([status,JSON.parse(body),out]);}});
  });
  const [notLoggedIn, anonBody]=await call();
  assert.equal(notLoggedIn,401);
  assert.deepEqual(anonBody,{status:'login-required'});
  const [ok,body,headers]=await call({headers:{cookie:cookie()}});
  assert.equal(ok,200);assert.deepEqual(body,{status:'signed-in'});
  assert.equal(headers['Cache-Control'],'no-store');assert.equal(headers['Set-Cookie'],undefined);
  assert.equal((await call({url:path+'?probe=1'}))[0],404);
  assert.equal((await call({method:'POST'}))[0],404);
});
