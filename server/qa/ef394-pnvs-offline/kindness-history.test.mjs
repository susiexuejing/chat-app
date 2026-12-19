import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {createOfflineQuizAccount} from './quiz-account.mjs';
import {createPreflight,phoneDigest} from './pnvs-preflight.mjs';
import {postgresReservation} from './pnvs-ledger.mjs';

const A='+8613000000000', B='+8613900000000'; // Synthetic only.
const origin='https://dev.douhaoyu.cn',prefix='/ceshi/';
const score=()=>({EI:[24,0],SN:[23,0],TF:[23,0],JP:[23,0]});

async function start(db,runId,accountKey) {
  const schema='ef_quiz_account_dev', storage='devAccount';
  const [phoneKey,browserKey,sessionKey]=Array.from({length:3},()=>randomBytes(32));
  const now=Date.now();
  const subjects=[A,B].map(number=>({digest:phoneDigest(phoneKey,number),limit:1}));
  const qa={runId,release:'f'.repeat(64),from:now-1000,until:now+120000,subjects};
  for(const {digest,limit} of subjects) for(const op of ['send','verify'])
    await db.query(`INSERT INTO ${schema}.run_budget(run_id,release_id,subject_digest,operation,starts_ms,ends_ms,max_calls) VALUES ($1,$2,$3,$4,$5,$6,$7)`,[qa.runId,qa.release,digest,op,qa.from,qa.until,limit]);
  const runtime={query:(sql,params)=>db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE ef_quiz_account_qa_runtime');
    return tx.query(sql,params);
  })};
  const app=createOfflineQuizAccount({db:runtime,storage,bankRevision:'f'.repeat(64),
    consentVersion:'dev-qa-kindness-history',runId,releaseId:qa.release,phoneKey,browserKey,accountKey,sessionKey,score,
    provider:{send:async({outId})=>({status:'accepted',outId}),verify:async({outId})=>({status:'pass',outId})},
    preflight:createPreflight({plan:{...qa,subjects,enabled:true,environment:'development',origin,prefix},phoneKey,reserve:postgresReservation(runtime,storage)})});
  return {app, async login(phone,bind) {
    const req={origin,prefix,phone,bind};
    const sent=await app.send({...req,requestId:randomBytes(16).toString('hex')});
    assert.equal(sent.status,'pending');
    return app.verify({...req,challengeId:sent.challengeId,code:'000000',consent:true});
  }};
}
const bindA='a'.repeat(64),bindB='b'.repeat(64),bindC='c'.repeat(64);
test('real DEV schema on local PGlite: guest denied, multiple reports, relogin after reopen, account isolation',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ef396-history-'));
 let db=new PGlite(dir);
 t.after(async()=>{await db.close();await rm(dir,{recursive:true,force:true});});
 await db.exec('CREATE ROLE ef_quiz_account_qa_runtime NOLOGIN');
 for(const file of ['migration.candidate.sql','kindness-history.candidate.sql'])
  await db.exec(await readFile(new URL('../../src/quiz-public/'+file,import.meta.url),'utf8'));
 const stable=randomBytes(32);
 const w1=await start(db,'ef394-qa-1123456789ab',stable);
 const input={submissionId:'e'.repeat(32),answers:[...'AABBC']};
 assert.deepEqual(await w1.app.saveKindness(input),{status:'login-required'});
 const a=await w1.login(A,bindA);
 assert.equal(a.status,'verified');
 const own={bind:bindA,session:a.session};
 assert.deepEqual(await w1.app.readKindness(own),{status:'signed-in',kindnessHistory:[]});
 assert.deepEqual(await w1.app.saveKindness({...own,...input,answers:['X']}),{status:'invalid-submission'});
 const saved=await w1.app.saveKindness({...own,...input});
 assert.equal(saved.status,'saved');
 assert.deepEqual(saved.kindnessReport.winners,['A','B']);
 assert.deepEqual(await w1.app.saveKindness({...own,...input}),saved);
 assert.deepEqual(await w1.app.saveKindness({...own,...input,answers:[...'CCCCC']}),{status:'submission-conflict'});
 const otherSave=await w1.app.saveKindness({...own,submissionId:'f'.repeat(32),answers:[...'DDDDD']});
 assert.equal(otherSave.status,'saved');
 assert.deepEqual(otherSave.kindnessReport.winners,['D']);
 await db.close();db=new PGlite(dir);
 const w2=await start(db,'ef394-qa-2123456789ab',stable);
 assert.deepEqual(await w2.app.readKindness(own),{status:'login-required'});
 const again=await w2.login(A,bindB);
 assert.deepEqual(await w2.app.readKindness({bind:bindB,session:again.session}),{status:'signed-in',kindnessHistory:[otherSave.kindnessReport,saved.kindnessReport]});
 const other=await w2.login(B,bindC);
 assert.deepEqual(await w2.app.readKindness({bind:bindC,session:other.session}),{status:'signed-in',kindnessHistory:[]});
 assert.deepEqual(await w2.app.readKindness({bind:bindC,session:again.session}),{status:'login-required'});
 assert.deepEqual(await w2.app.read({bind:bindB,session:again.session}),{status:'signed-in',report:null});
 assert.equal((await db.query('SELECT count(*)::int n FROM ef_quiz_account_dev.kindness_report')).rows[0].n,2);
});
