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
 }finally{if(db)await db.close();if(setup)await setup.close();await rm(dir,{force:true,recursive:true});}
});
