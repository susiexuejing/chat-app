import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDevPathStore,FIRST_PATTERN} from './pathStore.mjs';

test('PostgreSQL: same account survives re-login; other account, duplicates and stale edits fail closed',
  {skip:process.env.EF399_LOCAL_PG_FIXTURE!=='1'},async()=>{
    const {Client}=await import('pg');
    // Deliberately no environment-selected host, connection string or database.
    const db=new Client({host:'127.0.0.1',port:55439,database:'ef399_fixture',user:'ef399_fixture'});
    await db.connect();
    try {
      const dbName=(await db.query('SELECT current_database() AS name')).rows[0].name;
      assert.equal(dbName,'ef399_fixture');
      await db.query('CREATE SCHEMA ef_quiz_account_dev');
      await db.query(`CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY);
        CREATE TABLE ef_quiz_account_dev.session(browser_digest text PRIMARY KEY,token_digest text NOT NULL,
          account_id uuid NOT NULL REFERENCES ef_quiz_account_dev.account(id),expires_at timestamptz NOT NULL)`);
      await db.query(await readFile(new URL('./path-observation.candidate.sql',import.meta.url),'utf8'));
      const owner='84be0c7a-e643-4c8e-8e32-f9cd3808ed3a', other='84be0c7a-e643-4c8e-8e32-f9cd3808ed3b';
      await db.query('INSERT INTO ef_quiz_account_dev.account VALUES ($1),($2)',[owner,other]);
      async function session(a,b,account){
        const browserDigest=a.repeat(64),sessionDigest=b.repeat(64);
        await db.query(`INSERT INTO ef_quiz_account_dev.session VALUES ($1,$2,$3,now()+interval '10 min')
          ON CONFLICT(browser_digest) DO UPDATE SET token_digest=excluded.token_digest`,[browserDigest,sessionDigest,account]);
        return {browserDigest,sessionDigest};
      }
      const first=await session('a','b',owner), outsider=await session('c','d',other);
      const store=createDevPathStore(db);
      const one={requestId:'8fbc554c-403f-4461-9857-3fcd64b38e04',patternKey:FIRST_PATTERN,summary:{context:'extra-task-assigned',reaction:'took-on-extra-work',followThrough:null}};
      const two={...one,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e05'};
      assert.deepEqual(await store.recordObservation(first,one),{status:'path-disabled'});
      assert.deepEqual((await store.listPaths(first)).records,[]);
      await db.query('INSERT INTO ef_quiz_account_dev.chat_path_preference(account_id) VALUES ($1),($2)',[owner,other]);
      assert.deepEqual(await store.recordObservation(first,one),{status:'path-disabled'});
      await db.query('UPDATE ef_quiz_account_dev.chat_path_preference SET capture_enabled=true WHERE account_id IN ($1,$2)',[owner,other]);
      const saved=await store.recordObservation(first,one);
      assert.equal(saved.status,'saved');
      assert.equal(saved.hintAnchor,null);
      assert.deepEqual(await store.recordObservation(first,one),saved);
      assert.equal((await store.recordObservation(first,{...one,summary:{...one.summary,followThrough:'asked-about-ownership'}})).status,'conflict');
      assert.deepEqual((await store.listPaths(outsider)).records,[]);
      assert.equal((await store.recordObservation(outsider,{...two,priorId:saved.id})).priorId,null);
      const linked=await store.recordObservation(first,{...two,priorId:saved.id});
      assert.equal(linked.priorId,saved.id);
      assert.equal(linked.hintAnchor,two.requestId);
      assert.equal((await store.editNote(outsider,{id:saved.id,revision:1,note:'不可越界'})).status,'not-current');
      assert.deepEqual(await store.editNote(first,{id:saved.id,revision:1,note:'我可以先问问是否真的需要我。'}),{status:'updated',revision:2});
      assert.equal((await store.editNote(first,{id:saved.id,revision:1,note:'过时'})).status,'not-current');
      const relogged=await session('a','e',owner);
      assert.equal((await store.listPaths(first)).status,'login-required');
      const found=(await store.listPaths(relogged)).records;
      assert.equal(found.length,2);
      assert.equal(found[0].summary.response,'我先把额外的任务接了下来。');
      assert.equal(Object.hasOwn(found[0],'excerpt'),false);
      await assert.rejects(db.query(
        'UPDATE ef_quiz_account_dev.chat_path_observation SET summary=$1 WHERE id=$2',
        [JSON.stringify({...one.summary,raw:'不应保存的原句'}),saved.id]),{code:'23514'});
      assert.equal(found.find(r=>r.id===saved.id).note,'我可以先问问是否真的需要我。');
      const update={requestId:'8fbc554c-403f-4461-9857-3fcd64b38e06',id:saved.id,revision:2,
        summary:{...one.summary,followThrough:'asked-about-ownership'}};
      assert.equal((await store.continueObservation(outsider,update)).status,'not-current');
      assert.equal((await store.continueObservation(relogged,{...update,summary:{
        context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:'asked-for-views'
      }})).status,'not-current');
      const changed=await store.continueObservation(relogged,update);
      assert.deepEqual(changed,{status:'updated',id:saved.id,revision:3});
      assert.deepEqual(await store.continueObservation(relogged,update),changed);
      assert.equal((await store.continueObservation(relogged,{...update,id:linked.id})).status,'not-current');
      const afterContinuation=(await store.listPaths(relogged)).records;
      assert.equal(afterContinuation.length,2);
      const same=afterContinuation.find(r=>r.id===saved.id);
      assert.equal(same.summary.followThrough,'后来我问清楚了这项任务由谁负责。');
      assert.equal(same.note,'我可以先问问是否真的需要我。');
      assert.equal((await store.unlinkObservation(outsider,{id:saved.id,revision:3})).status,'not-current');
      assert.equal((await store.unlinkObservation(relogged,{id:saved.id,revision:2})).status,'not-current');
      assert.deepEqual(await store.unlinkObservation(relogged,{id:saved.id,revision:3}),{status:'unlinked',revision:4});
      const afterUnlink=(await store.listPaths(relogged)).records.find(r=>r.id===saved.id);
      assert.equal(afterUnlink.unlinked,true);
      assert.equal(afterUnlink.note,same.note);
      assert.equal(afterUnlink.summary.followThrough,same.summary.followThrough);
      assert.equal((await store.recordObservation(relogged,{...two,priorId:saved.id})).hintAnchor,null);
      assert.equal((await store.recordObservation(relogged,{
        ...two,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e07',priorId:saved.id,
      })).hintAnchor,null);
      await db.query('UPDATE ef_quiz_account_dev.chat_path_preference SET capture_enabled=false WHERE account_id=$1',[owner]);
      assert.equal((await store.recordObservation(relogged,{...two,requestId:'8fbc554c-403f-4461-9857-3fcd64b38e08'})).status,'path-disabled');
      assert.equal((await store.continueObservation(relogged,{...update,revision:4})).status,'path-disabled');
      assert.equal((await store.listPaths(relogged)).records.find(r=>r.id===saved.id).unlinked,true);
      await db.query('UPDATE ef_quiz_account_dev.session SET expires_at=now() WHERE browser_digest=$1',[relogged.browserDigest]);
      assert.equal((await store.listPaths(relogged)).status,'login-required');
    } finally { await db.end(); }
  });
