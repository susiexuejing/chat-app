import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeStandingPendingWriter} from './freeform-candidate/standing-pending-writer.mjs';
import {pendingPathsPg} from './freeform-candidate/pending-pg.mjs';
const enabled=process.env.GITHUB_ACTIONS==='true'&&process.env.EF399_LOCAL_PG_FIXTURE==='1';
const server=new URL('../../',import.meta.url);
const config={host:'127.0.0.1',port:55439,database:'ef399_fixture',user:'ef399_fixture'};
const prefix='00000000-0000-4000-8000-0000000000';
const source=n=>prefix+String(n).padStart(2,'0');

test('disposable PostgreSQL: freeform real writer returns existing row after lost reply and never keeps pre-commit failures',{skip:!enabled},async()=>{
 const {Client}=createRequire(new URL('package.json',server))('pg');
 const admin=new Client(config);
 await admin.connect();
 try{
  const v=(await admin.query("SELECT current_database() AS db, current_user AS u")).rows[0];
  assert.deepEqual(v,{db:'ef399_fixture',u:'ef399_fixture'});
  // Separate from the other path suite; the CI service is disposable.
  await admin.query('CREATE DATABASE ef399_freeform_fixture');
 }finally{await admin.end();}
 const testDb={...config,database:'ef399_freeform_fixture'};
 const writeDb=new Client(testDb);
 const readDb=new Client(testDb);
 await writeDb.connect();
 try{
  const v=(await writeDb.query("SELECT current_database() AS db, current_user AS u, to_regnamespace('ef_quiz_account_dev') IS NULL AS fresh")).rows[0];
  assert.deepEqual(v,{db:'ef399_freeform_fixture',u:'ef399_fixture',fresh:true});
  await writeDb.query(`CREATE SCHEMA ef_quiz_account_dev;
   CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY);
   CREATE TABLE ef_quiz_account_dev.session(browser_digest text PRIMARY KEY,token_digest text NOT NULL,
     account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id),expires_at timestamptz NOT NULL)`);
  for(const file of ['src/account-path-dev/path-observation.candidate.sql','src/account-path-dev/freeform-candidate/pending-episode.proposal.sql'])
   await writeDb.query(await readFile(new URL(file,server),'utf8'));
  const owner=source(1);
  const proof={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
  const scope={owner,session:source(2),thread:source(3),active:true,capture:true};
  await writeDb.query('INSERT INTO ef_quiz_account_dev.account VALUES ($1)',[owner]);
  await writeDb.query("INSERT INTO ef_quiz_account_dev.session VALUES ($1,$2,$3,now()+interval '10 minutes')",[proof.browserDigest,proof.sessionDigest,owner]);
  await writeDb.query("INSERT INTO ef_quiz_account_dev.chat_path_fixture_account(account_id,expires_at) VALUES ($1,now()+interval '10 minutes')",[owner]);
  await writeDb.query('INSERT INTO ef_quiz_account_dev.chat_path_preference(account_id,capture_enabled) VALUES ($1,true)',[owner]);
  const injections=[];
  const mk=(fault)=>makeStandingPendingWriter({enabled:true,environment:'DEV',resolveCurrent:async()=>scope,
   transaction:async work=>{
    await writeDb.query('BEGIN');
    let reply;
    try{
     reply=await work(writeDb);
     if(fault==='before-commit'){injections.push([fault,reply]);throw Error('fixture rollback');}
     await writeDb.query('COMMIT');
    }catch(e){await writeDb.query('ROLLBACK');throw e;}
    if(fault==='after-commit'){injections.push([fault,reply]);throw Error('fixture lost receipt');}
    return reply;
   }});
  const sample={anchor:source(4),event:'今天开会说完后没人接话',reaction:'我后来发消息问了同事'};
  await readDb.connect();
  const paths=pendingPathsPg(readDb);
  assert.deepEqual(await mk('after-commit')(proof,scope,sample),{status:'check-saved'});
  const found=await paths.resolveSave(proof,{origin:sample.anchor,episode:sample.anchor});
  assert.equal(found.status,'saved');assert.equal(found.revision,1);
  const editedNote='复验备注保留';
  await writeDb.query('UPDATE ef_quiz_account_dev.chat_path_pending_episode SET note=$1,revision=revision+1 WHERE id=$2 AND account_id=$3',[editedNote,found.id,owner]);
  assert.deepEqual(await mk()(proof,scope,sample),{status:'saved',id:found.id,revision:2});
  const list=await paths.list(proof);
  assert.equal(list.pending.length,1);
  assert.deepEqual(list.pending.map(r=>[r.id,r.note,r.revision]),[[found.id,editedNote,2]]);
  const failed={...sample,anchor:source(5)};
  assert.deepEqual(await mk('before-commit')(proof,scope,failed),{status:'check-saved'});
  assert.deepEqual(await paths.resolveSave(proof,{origin:failed.anchor,episode:failed.anchor}),{status:'unknown'});
  assert.equal((await paths.list(proof)).pending.length,1);
  assert.deepEqual(injections.map(([phase,answer])=>[phase,answer.status,answer.revision]),[
   ['after-commit','saved',1],['before-commit','saved',1]
  ]);
  assert.equal(injections[0][1].id,found.id);
  assert.notEqual(injections[1][1].id,found.id);
 }finally{
  await readDb.end();
  await writeDb.end();
 }
});
