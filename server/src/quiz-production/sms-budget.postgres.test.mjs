import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../qa/ef394-pnvs-offline/package.json',import.meta.url));
const {PGlite}=require('@electric-sql/pglite');
const sql=await readFile(new URL('./sms-budget.candidate.sql',import.meta.url),'utf8');
const check=async(db,digest)=>(await db.query('SELECT ef_quiz_sms_prod.reserve_send($1) AS ok',[digest])).rows[0].ok;
test('wrong DB rejects; correct dedicated DB defaults off and enforces both caps',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ef-quiz-budget-schema-'));
  let db;
  let fixture;
  try{
    db=await PGlite.create(dir);
    await assert.rejects(db.exec(sql),/wrong quiz database/);
    await db.exec('ROLLBACK');
    await db.exec('CREATE DATABASE ef_quiz_prod');
    await db.exec('CREATE ROLE ef_quiz_prod_runtime NOLOGIN');
    await db.close(); db=null;
    fixture=await PGlite.create(dir,{database:'ef_quiz_prod'});
    await fixture.exec(sql);
    const p='a'.repeat(64),q='b'.repeat(64),r='c'.repeat(64);
    await fixture.exec('SET ROLE ef_quiz_prod_runtime');
    assert.equal(await check(fixture,p),false);
    await assert.rejects(fixture.exec('SELECT * FROM ef_quiz_sms_prod.recipient_usage'),/permission denied/);
    await fixture.exec('RESET ROLE');
    await fixture.exec('UPDATE ef_quiz_sms_prod.policy SET enabled=true,global_limit=4,number_limit=3');
    await fixture.exec('SET ROLE ef_quiz_prod_runtime');
    assert.deepEqual(await Promise.all([p,p,p,p].map(value=>check(fixture,value))),[true,true,true,false]);
    assert.equal(await check(fixture,q),true);
    assert.equal(await check(fixture,r),false);
    await fixture.exec('RESET ROLE');
    assert.equal((await fixture.query('SELECT used FROM ef_quiz_sms_prod.global_usage')).rows[0].used,4);
    assert.equal((await fixture.query('SELECT count(*)::int AS n FROM ef_quiz_sms_prod.recipient_usage')).rows[0].n,2);
  }finally{
    if(fixture)await fixture.close();
    if(db)await db.close();
    await rm(dir,{recursive:true,force:true});
  }
});
