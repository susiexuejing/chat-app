import {PGlite} from '@electric-sql/pglite';import assert from 'node:assert/strict';
import {createCognitionIdentityGate} from '../cognitionIdentityGate.candidate.mjs';
const db=new PGlite();const A='00000000-0000-4000-8000-000000000001',C='00000000-0000-4000-8000-000000000002',B='00000000-0000-4000-8000-000000000003',proof={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.session(account_id uuid,browser_digest text,token_digest text,expires_at timestamptz); CREATE TABLE ef_quiz_account_dev.chat_path_fixture_account(account_id uuid,expires_at timestamptz); CREATE TABLE ef_quiz_account_dev.test_permission(account_id uuid primary key,epoch int,current_context_enabled boolean)');
await db.query("INSERT INTO ef_quiz_account_dev.session VALUES($1,$2,$3,now()+interval '1 hour')",[A,proof.browserDigest,proof.sessionDigest]);
await db.query("INSERT INTO ef_quiz_account_dev.chat_path_fixture_account VALUES($1,now()+interval '1 hour')",[A]);await db.query("INSERT INTO ef_quiz_account_dev.test_permission VALUES($1,2,true)",[A]);
const gate=createCognitionIdentityGate({enabled:true,environment:'DEV',resolveRegistry:async(s,c)=>c===C?{...s,thread:c}:null,
 readPermission:async(tx,account)=>(await tx.query('SELECT epoch,current_context_enabled FROM ef_quiz_account_dev.test_permission WHERE account_id=$1 FOR SHARE',[account])).rows[0]});
let r=await db.transaction(tx=>gate(tx,proof,C));assert.equal(r.account_id,A);assert.equal(r.permission_epoch,2);assert.equal(r.allow_epoch_reconcile,false);console.log('PASS verified fixture/session/registered thread and independent epoch');
assert.equal(await db.transaction(tx=>gate(tx,proof,B)),null);console.log('PASS unauthorized conversation rejected');
assert.equal(await db.transaction(tx=>gate(tx,{...proof,sessionDigest:'c'.repeat(64)},C)),null);console.log('PASS invalid session rejected');
await db.query('UPDATE ef_quiz_account_dev.test_permission SET current_context_enabled=false WHERE account_id=$1',[A]);
assert.equal(await db.transaction(tx=>gate(tx,proof,C)),null);console.log('PASS separate current-context permission required, legacy capture not consulted');
await db.query("UPDATE ef_quiz_account_dev.session SET expires_at=now()-interval '1 hour' WHERE account_id=$1",[A]);
assert.equal(await db.transaction(tx=>gate(tx,proof,C)),null);console.log('PASS expired session rejected');
assert.equal(await createCognitionIdentityGate({enabled:true,environment:'PROD'})(null,proof,C),null);console.log('PASS production/default off');
await db.close();
