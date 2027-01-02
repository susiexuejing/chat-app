import test from 'node:test';
import assert from 'node:assert/strict';
import {patchReviewedAccountSource} from './prepare-account-runtime.mjs';
const runtime="if(env.EF399_STANDING_GENERIC) { makeDevPilotCognitionFactory({enabled:true,auditSyntheticReceipt: audit}); }\nprepareReadOnly({existing:true});\n    let closed=false;";
const unix="const BASE='/ceshi/api/auth/v1/', HOST='dev.douhaoyu.cn';\nconst bounded=12288, x=1;";
test('preserves prior history, adds independently gated exact mode and shown receipt',()=>{
 const r=patchReviewedAccountSource('runtime.mjs',runtime);
 assert.match(r,/prepareReadOnly\(\{existing:true\}\)/);
 assert.match(r,/derivedReceiptEnabled:env.EF427_DEV_SHOWN_RECEIPT==='1'/);
 assert.match(r,/env.EF427_DEV_PATTERN_UI==='1'/);
 assert.match(r,/dispatchExisting:accountDispatch/);
 assert.match(r,/auth.experiment_id===experiment&&source.account_id===auth.account_id/);
 assert.equal(r.split('let closed=false;').length,2);
});
test('one exact POST and DEV mode only; drift fails closed',()=>{
 const u=patchReviewedAccountSource('unix-http.mjs',unix);
 assert.match(u,/EF_QUIZ_ACCOUNT_MODE==='standing-dev'.*EF427_DEV_PATTERN_UI==='1'.*route.add\('POST cognition-pattern'\)/);
 assert.doesNotMatch(u,/GET cognition-pattern/);
 assert.throws(()=>patchReviewedAccountSource('unix-http.mjs',unix+unix));
 assert.throws(()=>patchReviewedAccountSource('runtime.mjs',runtime.replace('prepareReadOnly','notHistory')));
});
