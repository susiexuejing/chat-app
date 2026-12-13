import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {startProductionQuizCandidate} from './service.candidate.mjs';

function fixture(){
 let live=true;
 const events=[];
 const m={schema:'ceshi-release-v1',site:'ceshi.douhaoyu.cn',database:'ef_quiz_prod',
  ingressPath:'/run/ef-quiz-production/http.sock',commit:'a'.repeat(40),
  targetInstance:'i-fixtureinstance0123',frontendSha256:'b'.repeat(64),backendSha256:'c'.repeat(64),
  accountReference:'prod/ceshi/account/synthetic',consentVersion:'prod-quiz-fixture',
  privacyNotice:'https://ceshi.douhaoyu.cn/ceshi/legal/privacy.html',
  terms:'https://ceshi.douhaoyu.cn/ceshi/legal/terms.html'};
 const document=Buffer.from(JSON.stringify(m));
 const digest=createHash('sha256').update(document).digest('hex');
 const env={EF_QUIZ_PROD_MODE:'approved-public-ceshi',EF_QUIZ_PROD_MANIFEST:digest};
 const input={env,pinned:{...m,digest},security:{active:()=>live},
  readManifest:async()=>{events.push('manifest');return document;},
  verifyApprovals:async hash=>{events.push('approvals');return {digest:hash,
   owner:{verified:true,principal:'fixture-owner'},cto:{verified:true,principal:'fixture-cto'},
   qa:{verified:true,principal:'fixture-qa'}};},
  loadKeySet:async()=>{assert.fail('No key or database lookup in this composition test');},
  readSmsConfig:async hash=>{assert.equal(hash,digest);events.push('sms-config');return {};},
  loadCredentials:async({digest:hash,signal})=>{assert.equal(hash,digest);assert.ok(signal);events.push('credentials');return {};},
 };
 const dependencies={
  listen:async(create,active)=>{events.push('listen');assert.equal(active(),true);return create();},
  connectFactory:({env:value})=>{events.push('db-factory');assert.equal(value,env);return ()=>assert.fail('No database calls');},
  prepare:async({readApprovedManifest,loadSms})=>{
   assert.equal(await readApprovedManifest('wrong'),null);
   assert.equal((await readApprovedManifest(digest)).verified,true);
   return {sms:await loadSms(digest)};
  },
  makeSms:({config:{active},loadCredentials})=>({
   health:async()=>{assert.equal(active(),true);await loadCredentials({signal:new AbortController().signal});return {status:'ready'};},
   send:()=>assert.fail('No SMS sends'),verify:()=>assert.fail('No SMS verification'),
  }),
 };
 return {events,input,dependencies,revoke:()=>{live=false;}};
}

test('disabled mode and database overrides do not read manifest or listen',async()=>{
 for(const change of [{EF_QUIZ_PROD_MODE:'off'},{PGHOST:'not-local'}]){
  const {events,input,dependencies}=fixture();
  input.env={...input.env,...change};
  await assert.rejects(startProductionQuizCandidate(input,dependencies),/not approved/);
  assert.deepEqual(events,[]);
 }
});
test('mismatched digest, missing approval, or revoked permission never opens listener',async()=>{
 for(const kind of ['hash','approval','revoked']){
  const {events,input,dependencies,revoke}=fixture();
  const read=input.readManifest, approvals=input.verifyApprovals;
  if(kind==='hash')input.readManifest=async()=>Buffer.concat([await read(),Buffer.from(' ')]);
  if(kind==='approval')input.verifyApprovals=async h=>({...await approvals(h),qa:null});
  if(kind==='revoked')input.verifyApprovals=async h=>{const result=await approvals(h);revoke();return result;};
  await assert.rejects(startProductionQuizCandidate(input,dependencies),/not approved/);
  assert.equal(events.includes('listen'),false);
  assert.equal(events.includes('sms-config'),false);
 }
});
test('approved release composes conditional SMS with digest-bound credentials, without a send',async()=>{
 const {events,input,dependencies}=fixture();
 const {sms}=await startProductionQuizCandidate(input,dependencies);
 assert.equal(typeof sms.send,'function');
 assert.deepEqual(events,['manifest','approvals','listen','db-factory','sms-config','credentials']);
});
test('unavailable SMS cannot start the candidate runtime',async()=>{
 const {input,dependencies}=fixture();
 dependencies.makeSms=()=>({health:async()=>({status:'unavailable'})});
 await assert.rejects(startProductionQuizCandidate(input,dependencies),/SMS not ready/);
});
