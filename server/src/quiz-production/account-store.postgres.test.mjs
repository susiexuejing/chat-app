import {createServer,request} from 'node:http';
import {createProductionRequestHandler,verifyFd} from './unix-ingress.candidate.mjs';
import {prepareProductionQuiz,productionTarget} from './bootstrap.candidate.mjs';
import {createProductionQuizTransport} from './http-transport.candidate.mjs';
import {questions} from '../../qa/ef394-pnvs-offline/approved-quiz93.mjs';
import {createProductionReports} from './report-runtime.candidate.mjs';
import {createHash} from 'node:crypto';
import {createProductionOtp} from './otp-runtime.candidate.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../qa/ef394-pnvs-offline/package.json',import.meta.url));
const { PGlite }=require('@electric-sql/pglite');
const sql=await readFile(new URL('./account-store.candidate.sql',import.meta.url),'utf8');
const otpSql=await readFile(new URL('./otp-challenge.candidate.sql',import.meta.url),'utf8');
const budgetSql=await readFile(new URL('./sms-budget.candidate.sql',import.meta.url),'utf8');
test('production fixture denies raw rows and enforces same account, idempotency, and logout',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ceshi-account-store-'));let setup,db;
 try{
  setup=await PGlite.create(dir);
  await assert.rejects(setup.exec(sql),/wrong production quiz database/);
  await setup.exec('ROLLBACK');
  await setup.exec('CREATE DATABASE ef_quiz_prod');
  await setup.exec('CREATE ROLE ef_quiz_prod_runtime NOLOGIN');
  await setup.close();setup=null;
  db=await PGlite.create(dir,{database:'ef_quiz_prod'});await db.exec(sql);await db.exec(otpSql);await db.exec(budgetSql);
  await db.exec('SET ROLE ef_quiz_prod_runtime');
  await assert.rejects(db.exec('SELECT * FROM ef_quiz_accounts_prod.account'),/permission denied/);
  const ns='ef_quiz_accounts_prod';
  const a='a'.repeat(64),b='b'.repeat(64),x='1'.repeat(64),y='2'.repeat(64),z='3'.repeat(64),k='d'.repeat(32);
  const open=async(phone,token)=>(await db.query('SELECT '+ns+'.open_verified_session($1,$2,$3) AS ok',[phone,token,'prod-quiz-fixture'])).rows[0].ok;
  const store=async(token,test,key,doc)=>(await db.query('SELECT '+ns+'.store_report($1,$2,$3,$4::jsonb) AS id',[token,test,key,JSON.stringify(doc)])).rows[0].id;
  const read=async(token,test)=>(await db.query('SELECT * FROM '+ns+'.read_reports($1,$2)',[token,test])).rows;
  assert.equal(await open(a,x),true);
  assert.equal(await open(b,y),true);
  assert.equal(await store(y,'kindness',k,{winners:['A'],answers:['A']}),null);
  assert.equal(await store(x,'personality',k,{scores:{EI:[12,12],SN:[20,3],TF:[12,11]},bankRevision:a}),null);
  const doc={scores:{EI:[12,12],SN:[20,3],TF:[12,11],JP:[10,13]},bankRevision:a};
  assert.notEqual(await store(x,'personality',k,doc),null);
  const id=await store(x,'kindness',k,{winners:['A','B']});
  assert.notEqual(id,null);assert.equal(await store(x,'kindness',k,{winners:['A','B']}),id);
  assert.equal(await store(x,'kindness',k,{winners:['A']}),null);
  assert.deepEqual(await read(y,'kindness'),[]);assert.deepEqual(await read(y,'personality'),[]);
  await db.query('SELECT '+ns+'.close_session($1)',[x]);assert.deepEqual(await read(x,'kindness'),[]);
  assert.equal(await open(a,z),true);
  assert.equal((await read(z,'kindness')).length,1);assert.equal((await read(z,'personality')).length,1);
  assert.equal(await store(x,'kindness','e'.repeat(32),{winners:['D']}),null);
  const otp=async(fn,...args)=>(await db.query('SELECT ef_quiz_otp_prod.'+fn+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') AS ok',args)).rows[0].ok;
  const cid='1'.repeat(32), next='2'.repeat(32), lease='3'.repeat(32), other='4'.repeat(32), policy='prod-quiz-fixture';
  await assert.rejects(db.exec('SELECT * FROM ef_quiz_otp_prod.attempt'),/permission denied/);
  assert.equal(await otp('reserve',a,b,cid,policy),true);
  assert.equal(await otp('claim',a,b,cid,policy,lease),false);
  assert.equal(await otp('reserve',a,x,next,policy),false);
  assert.equal(await otp('mark_accepted',a,cid),true);
  assert.equal(await otp('claim',a,x,cid,policy,lease),false);
  assert.equal(await otp('claim',a,b,cid,'prod-quiz-other',lease),false);
  assert.equal(await otp('claim',a,b,cid,policy,lease),true);
  assert.equal(await otp('claim',a,b,cid,policy,other),false);
  assert.equal(await otp('finish',a,cid,other,true),false);
  assert.equal(await otp('finish',a,cid,lease,false),true);
  assert.equal(await otp('claim',a,b,cid,policy,other),true);
  assert.equal(await otp('finish',a,cid,other,true),true);
  assert.equal(await otp('claim',a,b,cid,policy,lease),false);
  await db.exec('RESET ROLE; UPDATE ef_quiz_otp_prod.attempt SET sent_at=clock_timestamp()-interval \'61 seconds\'; SET ROLE ef_quiz_prod_runtime');
  assert.equal(await otp('reserve',a,b,next,policy),true);
  assert.equal(await otp('mark_accepted',a,cid),false);
  assert.equal(await otp('mark_accepted',a,next),true);
  for(const l of [lease,other,cid]){
    assert.equal(await otp('claim',a,b,next,policy,l),true);
    assert.equal(await otp('finish',a,next,l,false),true);
  }
  assert.equal(await otp('claim',a,b,next,policy,lease),false);
  await db.exec("RESET ROLE; UPDATE ef_quiz_otp_prod.attempt SET expires_at=clock_timestamp()-interval '1 second'; SET ROLE ef_quiz_prod_runtime");
  assert.equal(await otp('mark_accepted',a,next),false);

  // Run candidate orchestration against this same ephemeral database with a
  // fake provider. The fixed token makes a second session insert fail inside
  // SQL, rather than faking an error before the statement reaches PostgreSQL.
  let sequence=0, sends=0, checks=0, verifyMode='pass', hold=null;
  const bytes=n=>n===32?Buffer.alloc(32,42):createHash('sha256').update(String(++sequence)).digest().subarray(0,n);
  const keys=Object.fromEntries(['phone','browser','account','session','budget'].map(k=>[k,createHash('sha256').update('fixture-'+k).digest()]));
  const provider={
    send:async({outId})=>{sends++;return {status:'accepted',outId};},
    verify:async({outId})=>{checks++;if(hold){hold.enter();await hold.wait;}return verifyMode==='pass'?{status:'pass',outId}:null;},
  };
  const runtime=createProductionOtp({db,upstream:provider,active:()=>true,policy,keys,bytes});
  const req={phone:'+8613800000000',bind:'5'.repeat(64),consent:true,code:'123456'};
  assert.equal((await runtime.send({...req,consent:false})).status,'not-verified');
  assert.equal((await runtime.send(req)).status,'not-verified');
  assert.equal(sends,0);
  await db.exec('RESET ROLE; UPDATE ef_quiz_sms_prod.policy SET enabled=true,global_limit=3,number_limit=2; SET ROLE ef_quiz_prod_runtime');
  // Let the first synthetic disabled-budget probe clear its cooldown.
  await db.exec("RESET ROLE; UPDATE ef_quiz_otp_prod.attempt SET sent_at=clock_timestamp()-interval '61 seconds'; SET ROLE ef_quiz_prod_runtime");
  const issued=await runtime.send(req);
  assert.equal(issued.status,'pending');
  assert.equal((await runtime.send(req)).status,'not-verified');
  assert.equal(sends,1);
  const confirm={...req,challengeId:issued.challengeId};
  assert.equal((await runtime.verify({...confirm,bind:'6'.repeat(64)})).status,'not-verified');
  assert.equal(checks,0);
  let release,enter;
  const wait=new Promise(resolve=>{release=resolve;});
  const entered=new Promise(resolve=>{enter=resolve;});
  hold={enter,wait};
  const pending=runtime.verify(confirm);
  await Promise.race([entered,pending.then(()=>{throw new Error('provider check not reached');})]);
  assert.equal((await runtime.verify(confirm)).status,'not-verified');
  release();
  const signedIn=await pending;
  hold=null;
  assert.equal(signedIn.status,'verified');
  assert.equal(checks,1);
  assert.equal((await runtime.verify(confirm)).status,'not-verified');
  assert.equal(checks,1);
  const req2={...req,phone:'+8613800000001'};
  let issued2=await runtime.send(req2);
  assert.equal(issued2.status,'pending');
  assert.equal((await runtime.verify({...req2,challengeId:issued2.challengeId})).status,'not-verified');
  // The fixed duplicate session digest causes a real transaction rollback.
  // The lease is still claimed and a retry cannot ask the provider again.
  assert.equal((await runtime.verify({...req2,challengeId:issued2.challengeId})).status,'not-verified');
  assert.equal(checks,2);
  verifyMode='ambiguous';
  const req3={...req,phone:'+8613800000002'};
  issued2=await runtime.send(req3);
  assert.equal(issued2.status,'pending');
  assert.equal((await runtime.verify({...req3,challengeId:issued2.challengeId})).status,'not-verified');
  assert.equal((await runtime.verify({...req3,challengeId:issued2.challengeId})).status,'not-verified');
  assert.equal(checks,3);
  assert.equal((await runtime.send({...req,phone:'+8613800000003'})).status,'not-verified');
  assert.equal(sends,3);

  const reports=createProductionReports({db,active:()=>true,sessionKey:keys.session});
  const browser={bind:req.bind,session:signedIn.session};
  const otherBrowser={...browser,bind:'7'.repeat(64)};
  assert.deepEqual(await reports.read(otherBrowser),{status:'login-required'});
  assert.deepEqual(await reports.readKindness(browser),{status:'signed-in',kindnessHistory:[]});
  const five={...browser,submissionId:'c'.repeat(32),answers:['A','B','A','B','C']};
  const saved=await reports.saveKindness(five);
  assert.equal(saved.status,'saved');
  assert.deepEqual(saved.kindnessReport.winners,['A','B']);
  assert.equal((await reports.saveKindness(five)).kindnessReport.id,saved.kindnessReport.id);
  assert.deepEqual(await reports.saveKindness({...five,answers:['A','A','A','B','C']}),{status:'submission-conflict'});
  assert.deepEqual(await reports.readKindness(browser),{status:'signed-in',kindnessHistory:[saved.kindnessReport]});
  const personality=await reports.save({...browser,submissionId:'a'.repeat(32),answers:Array(93).fill('A')});
  assert.equal(personality.status,'saved');
  assert.equal(personality.report.sides.length,4);
  assert.deepEqual(await reports.read(browser),{status:'signed-in',report:personality.report});
  assert.deepEqual(await reports.logout(otherBrowser),{status:'signed-out'});
  assert.equal((await reports.read(browser)).status,'signed-in');
  assert.deepEqual(await reports.logout(browser),{status:'signed-out'});
  assert.deepEqual(await reports.read(browser),{status:'login-required'});
  assert.deepEqual(await reports.readKindness(browser),{status:'login-required'});

  // Exercise the real quiz request/response shapes in memory. No native
  // listener is mounted; true stands in for the trusted production edge.
  await db.exec('RESET ROLE; UPDATE ef_quiz_sms_prod.policy SET global_limit=4; SET ROLE ef_quiz_prod_runtime');
  verifyMode='pass';
  let dispatch=createProductionQuizTransport({enabled:true,service:{...runtime,...reports}});
  const host='ceshi.douhaoyu.cn', origin='https://'+host;
  const base='/ceshi/api/auth/v1/';
  const data={phone:'+8613800000004',requestId:'d'.repeat(32),consent:true};
  const api=(method,route,payload={},opts={})=>{
   const {verified=true,path=base+route,extra={},sessionCookie,raw}=opts;
   return dispatch({method,path,headers:{host,origin,'sec-fetch-site':'same-origin','content-type':'application/json',
    ...(sessionCookie?{cookie:sessionCookie}:{}),...extra},rawBody:raw??(method==='POST'?JSON.stringify(payload):'')},verified);
  };
  assert.equal((await api('POST','challenge',data,{verified:false,extra:{'x-forwarded-proto':'https'}})).http,404);
  assert.equal((await api('POST','challenge',data,{extra:{host:'dev.douhaoyu.cn'}})).http,404);
  assert.equal((await api('POST','challenge',data,{extra:{origin:'https://dev.douhaoyu.cn'}})).http,403);
  assert.equal((await api('POST','challenge',data,{extra:{'sec-fetch-site':'same-site'}})).http,403);
  assert.equal((await api('POST','challenge',data,{path:base+'challenge?foo=bar'})).http,404);
  assert.equal((await api('POST','challenge',data,{raw:'x'.repeat(12289)})).http,400);
  assert.equal((await api('POST','challenge',{...data,consent:false})).http,400);
  assert.equal((await api('GET','kindness-result')).http,401);
  assert.equal(sends,3);
  const start=await api('POST','challenge',data);
  assert.equal(start.http,200);
  assert.equal(sends,4);
  assert.equal(start.headers['Cache-Control'],'no-store');
  const cookiePair=lines=>lines.map(l=>l.split(';')[0]).join('; ');
  const sendCookies=start.headers['Set-Cookie'];
  assert.ok(sendCookies.every(c=>c.includes('Secure; HttpOnly; SameSite=Strict')));
  const form={phone:data.phone,code:'654321',challengeId:start.body.challengeId,consent:true};
  assert.equal((await api('POST','verify',form)).http,422);
  const login=await api('POST','verify',form,{sessionCookie:cookiePair(sendCookies)});
  assert.deepEqual(login.body,{status:'verified'});
  const ck=cookiePair(login.headers['Set-Cookie']);
  assert.equal((await api('POST','verify',form,{sessionCookie:ck})).http,422);
  const savedViaHttp=await api('POST','kindness-result',{submissionId:five.submissionId,answers:five.answers},{sessionCookie:ck});
  assert.equal(savedViaHttp.http,200);
  const seen=await api('GET','kindness-result',{}, {sessionCookie:ck});
  assert.deepEqual(seen.body.kindnessHistory,[savedViaHttp.body.kindnessReport]);
  const choices=questions.map(q=>({id:q.id,option:'A'}));
  const personalityHttp=await api('POST','result',{submissionId:'e'.repeat(32),choices},{sessionCookie:ck});
  assert.equal(personalityHttp.http,200);
  assert.deepEqual((await api('GET','result',{}, {sessionCookie:ck})).body.report,personalityHttp.body.report);
  const logout=await api('POST','logout',{}, {sessionCookie:ck});
  assert.equal(logout.http,200);
  assert.ok(logout.headers['Set-Cookie'].every(c=>c.includes('Max-Age=0')));
  assert.equal((await api('GET','kindness-result',{}, {sessionCookie:ck})).http,401);

  // Simulate replacing the service: close the database handle and replace all
  // service objects. The deployment identity keys must stay the same.
  await db.close();db=null;
  db=await PGlite.create(dir,{database:'ef_quiz_prod'});
  await db.exec('UPDATE ef_quiz_sms_prod.policy SET global_limit=6');
  await db.exec("UPDATE ef_quiz_otp_prod.attempt SET sent_at=clock_timestamp()-interval '61 seconds'");
  await db.exec('SET ROLE ef_quiz_prod_runtime');
  const stable=Object.fromEntries(Object.entries(keys).map(([k,v])=>[k,Buffer.from(v)]));
  dispatch=createProductionQuizTransport({enabled:true,service:{
    ...createProductionOtp({db,upstream:provider,active:()=>true,policy,keys:stable,bytes}),
    ...createProductionReports({db,active:()=>true,sessionKey:stable.session}),
  }});
  assert.equal((await api('GET','kindness-result',{}, {sessionCookie:ck})).http,401);
  async function authenticateAgain(phone,requestId){
   const challenge=await api('POST','challenge',{...data,phone,requestId});
   assert.equal(challenge.http,200);
   const nextLogin=await api('POST','verify',{...form,phone,challengeId:challenge.body.challengeId},
     {sessionCookie:cookiePair(challenge.headers['Set-Cookie'])});
   assert.equal(nextLogin.body.status,'verified');
   return cookiePair(nextLogin.headers['Set-Cookie']);
  }
  const sameLogin=await authenticateAgain(data.phone,'a'.repeat(32));
  const unchanged=await api('GET','kindness-result',{}, {sessionCookie:sameLogin});
  assert.deepEqual(unchanged.body.kindnessHistory,[savedViaHttp.body.kindnessReport]);
  assert.deepEqual((await api('GET','result',{}, {sessionCookie:sameLogin})).body.report,personalityHttp.body.report);
  const separate=await authenticateAgain('+8613800000005','b'.repeat(32));
  assert.deepEqual((await api('GET','kindness-result',{}, {sessionCookie:separate})).body.kindnessHistory,[]);
  assert.equal((await api('GET','result',{}, {sessionCookie:separate})).body.report,null);

  // Start the composed candidate in-memory. PGlite is not a real Unix peer;
  // this sets SQL session identity to exercise checks, not to certify a host.
  let configured=true, closes=0, connects=0, smsLoad=0, supply=true;
  const manifestHash='a'.repeat(64);
  const reference='prod/ceshi/account/continuity-fixture';
  const goodConfig={EF_QUIZ_PROD_MODE:'approved-public-ceshi',EF_QUIZ_PROD_MANIFEST:manifestHash};
  const options={
   env:goodConfig,security:{active:()=>configured},
   readApprovedManifest:async()=>({verified:true,digest:manifestHash,site:'ceshi.douhaoyu.cn',accountReference:reference,consentVersion:policy}),
   connectPeer:async target=>{
    assert.deepEqual(target,productionTarget);
    connects++;
    return {query:(...args)=>db.query(...args),end:async()=>{closes++;}};
   },
   loadKeySet:async()=>({reference,keys:stable}),
   loadSms:async()=>{smsLoad++;return supply?provider:null;},
  };
  assert.equal((await prepareProductionQuiz({...options,env:{}})).enabled,false);
  assert.equal((await prepareProductionQuiz({...options,env:{...goodConfig,PGHOST:'not-prod'}})).enabled,false);
  assert.equal((await prepareProductionQuiz({...options,readApprovedManifest:async()=>({verified:false})})).enabled,false);
  assert.equal(connects,0);
  // SET ROLE alone is insufficient: the original SQL session is still the owner.
  assert.equal((await prepareProductionQuiz(options)).enabled,false);
  assert.equal(smsLoad,0);
  assert.equal(closes,1);
  await db.exec('RESET ROLE; SET SESSION AUTHORIZATION ef_quiz_prod_runtime');
  supply=false;
  assert.equal((await prepareProductionQuiz(options)).enabled,false);
  assert.equal(smsLoad,1);
  assert.equal(closes,2);
  supply=true;
  assert.equal((await prepareProductionQuiz({...options,loadKeySet:async()=>({reference:'dev-wrong',keys:stable})})).enabled,false);
  assert.equal(smsLoad,1);
  const ready=await prepareProductionQuiz(options);
  assert.equal(ready.enabled,true);
  assert.deepEqual(await ready.health(),{status:'ready'});
  const probe={method:'GET',path:base+'kindness-result',headers:{host,'x-forwarded-proto':'https',cookie:sameLogin}};
  assert.equal((await ready.dispatch(probe,false)).http,404);
  assert.equal((await ready.dispatch(probe,true)).body.kindnessHistory[0].id,savedViaHttp.body.kindnessReport.id);
  configured=false;
  assert.deepEqual(await ready.health(),{status:'unavailable'});
  assert.equal((await ready.dispatch(probe,true)).http,404);
  await ready.close();await ready.close();
  assert.equal(closes,4);

  // A real temporary Unix socket exercises the HTTP boundary without
  // provisioning systemd, touching production, or sending any real SMS.
  let acceptEdge=true, forwardedChecks=0;
  const handler=createProductionRequestHandler({allowed:()=>acceptEdge,dispatch:(req,verified)=>{
   assert.equal(verified,true);
   assert.equal(req.headers['x-forwarded-proto'],undefined);
   forwardedChecks++;
   return {http:401,body:{status:'login-required'}};
  }});
  const socketPath=join(dir,'private-fixture.sock');
  const local=createServer(handler);
  const tcp=createServer(handler);
  const listen=(server,target)=>new Promise((resolve,reject)=>{
   server.once('error',reject);server.listen(target,resolve);
  });
  const get=target=>new Promise((resolve,reject)=>{
   const req=request({...target,path:base+'result',method:'GET',agent:false,
    headers:{Host:host,'X-Forwarded-Proto':'https'}},res=>{
     res.resume();res.once('error',reject);res.once('end',()=>resolve(res.statusCode));
    });
   req.once('error',reject);req.end();
  });
  const shut=server=>new Promise(resolve=>{
   if(!server.listening){resolve();return;}
   server.close(resolve);server.closeAllConnections();
  });
  try{
   await listen(local,socketPath);await listen(tcp,{host:'127.0.0.1',port:0});
   assert.equal(await get({host:'127.0.0.1',port:tcp.address().port}),404);
   assert.equal(forwardedChecks,0);
   assert.equal(await get({socketPath}),401);
   assert.equal(forwardedChecks,1);
   acceptEdge=false;
   assert.equal(await get({socketPath}),404);
   assert.equal(forwardedChecks,1);
   assert.throws(()=>verifyFd({LISTEN_PID:'10',LISTEN_FDS:'1',LISTEN_FDNAMES:'ef-quiz-account-http'},10),/Expected named Unix activation/);
  }finally{await shut(tcp);await shut(local);}
 }finally{if(db)await db.close();if(setup)await setup.close();await rm(dir,{force:true,recursive:true});}
});
