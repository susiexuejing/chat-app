// One-time explicitly approved DEV source manifest registration. The operator
// is separate from the worker/account, uses local peer auth, and never reads raw
// chat or creates analysis/memory permissions. No paid calls.
import {Pool} from 'pg';
import {constants as C} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {createDerivedSyntheticRegistration,verifyDerivedScopeOperatorStorage} from './account-path-dev/freeform-candidate/cognition-v02/derivedSyntheticRegistration.mjs';
import {makeLocalRoleTransaction} from './account-path-dev/freeform-candidate/cognition-v02/prepareDerivedWorkerRuntime.mjs';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const nat=x=>typeof x==='string'&&/^\d{1,9}$/.test(x)?Number(x):NaN;
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
async function load(gid){
 let h;try{const dir=await lstat('/run/ef427-dev-scope-operator');if(!dir.isDirectory()||dir.uid!==0||dir.gid!==gid||(dir.mode&0o027)!==0)return null;
 h=await open('/run/ef427-dev-scope-operator/manifest.json',C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);const s=await h.stat();if(!s.isFile()||s.uid!==0||s.gid!==gid||s.nlink!==1||(s.mode&0o027)!==0||s.size>65536)return null;return JSON.parse(await h.readFile('utf8'));}catch{return null;}finally{await h?.close().catch(()=>{});}
}
async function main(env=process.env){
 const uid=process.getuid?.(),gid=process.getgid?.(),configured=nat(env.EF427_DEV_SCOPE_OPERATOR_UID);
 if(env.NODE_ENV!=='development'||env.EF427_DEV_SCOPE_OPERATOR!=='1'||!uid||uid!==configured||gid!==nat(env.EF427_DEV_SCOPE_OPERATOR_GID)||uid===nat(env.EF427_DEV_PRIVATE_WORKER_UID)||uid===nat(env.EF399_DEV_PRIVATE_ACCOUNT_UID)||env.DASHSCOPE_API_KEY||env.DASHSCOPE_API_KEY_LIGHT)return {status:'disabled'};
 const m=await load(gid);if(!m||!id(m.account_id)||typeof m.experiment_id!=='string'||!m.experiment_id||m.experiment_id.length>120||!Number.isSafeInteger(m.source_permission_epoch)||m.source_permission_epoch<0||!Array.isArray(m.entries)||!m.entries.length||m.entries.length>50||new Set(m.entries.map(x=>x.turn_id)).size!==m.entries.length||m.entries.some(e=>![e.turn_id,e.conversation_id,e.user_message_id].every(id)||!hex(e.user_sha256)))return {status:'manifest_denied'};
 const pool=new Pool({host:'/run/ef-quiz-postgres-dev',port:55439,database:'ef_quiz_qa_dev',user:'ef_derived_scope_operator_qa',max:1,connectionTimeoutMillis:1500,allowExitOnIdle:true});
 const proof=Object.freeze({}),entries=new Map(m.entries.map(e=>[e.turn_id,Object.freeze({...e,approved:true,account_id:m.account_id,experiment_id:m.experiment_id,permission_epoch:m.source_permission_epoch})]));
 try{
  if(!await verifyDerivedScopeOperatorStorage(pool))return {status:'storage_denied'};
  const register=createDerivedSyntheticRegistration({enabled:true,environment:'DEV',transaction:makeLocalRoleTransaction(pool),verifyStorage:()=>verifyDerivedScopeOperatorStorage(pool),authorizeManifest:async(_tx,p,t)=>p===proof?entries.get(t.turn_id):null});
  const outcomes=[];for(const e of m.entries){const r=await register(proof,{turn_id:e.turn_id,conversation_id:e.conversation_id});outcomes.push({turn_id:e.turn_id,status:r.status,...(id(r.source_ref)?{source_ref:r.source_ref}:{})});if(!['registered','already_registered'].includes(r.status))return {status:'incomplete',outcomes};}
  return {status:'complete',outcomes};
 }finally{await pool.end().catch(()=>{});}
}
const result=await main().catch(()=>({status:'failed'}));console.info(JSON.stringify({event:'ef427.dev.scope-registration',...result}));if(result.status!=='complete')process.exitCode=1;
