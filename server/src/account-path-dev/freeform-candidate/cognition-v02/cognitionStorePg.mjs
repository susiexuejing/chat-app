// Local EF-425 candidate. No provider API, app wiring, deployment or automatic retries.
// authorize() must verify the actual session, registered conversation and permission
// epoch using THIS transaction and lock/version the authorization source appropriately.
// Validation functions are trusted internal gate callbacks, never browser fields.
import {applyUserPatch} from './cognitionBoundary.mjs';
const schema='ef_quiz_account_dev';
const stateTable=schema+'.chat_context_state',turnTable=schema+'.chat_logical_turn',
 attemptTable=schema+'.chat_turn_attempt',opTable=schema+'.chat_context_op';
const validId=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const text=(x,n)=>typeof x==='string'&&x.trim()&&[...x].length<=n&&!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(x);
const res=(status,fields={})=>({status,...fields});
const json=(x)=>JSON.stringify(x);
export function createCognitionStorePg({transaction,authorize,validatePatch,validateResponse,validateControl,appendHistoryTx,validateExplicitControls=()=>[]}={}){
 if(![transaction,authorize,validatePatch,validateResponse,validateControl,appendHistoryTx,validateExplicitControls].every(x=>typeof x==='function'))throw TypeError('missing trusted dependency');
 async function run(proof,conversation,fn,{create=false}={}){
  if(!validId(conversation))return res('invalid');
  // No fallback to user-supplied account/epoch; no data access prior to auth.
  return transaction(async tx=>{
   const auth=await authorize(tx,proof,conversation);
   if(!auth||!validId(auth.account_id)||auth.conversation_id!==conversation||!rev(auth.permission_epoch))return res('denied');
   const p=[auth.account_id,conversation];
   if(create&&auth.allow_create===true){
    await tx.query(`INSERT INTO ${stateTable}(account_id,conversation_id,permission_epoch) VALUES($1,$2,$3) ON CONFLICT(conversation_id) DO NOTHING`,[...p,auth.permission_epoch]);
   }
   const state=(await tx.query(`SELECT revision::text,permission_epoch::text,context,active_turn_id FROM ${stateTable} WHERE account_id=$1 AND conversation_id=$2 FOR UPDATE`,p)).rows[0];
   if(!state)return res('not_current');
   if(Number(state.permission_epoch)!==auth.permission_epoch)return res('denied');
   if(!rev(Number(state.revision)))return res('invalid_state');
   return fn(tx,p,state,auth);
  });
 }
 const getTurn=async(tx,p,id)=> (await tx.query(`SELECT turn_id,request_id,user_message_id,user_text,status,assistant_message_id,assistant_text,committed_attempt_id FROM ${turnTable} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 FOR UPDATE`,[...p,id])).rows[0];
 const getAttempt=async(tx,p,tid,aid)=>(await tx.query(`SELECT attempt_id,turn_id,expected_revision::text,permission_epoch::text,status FROM ${attemptTable} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND attempt_id=$4 FOR UPDATE`,[...p,tid,aid])).rows[0];
 const current=(s,input)=>s.active_turn_id===input.turn_id&&Number(s.revision)===input.expected_revision;
 const validKey=i=>i&&validId(i.turn_id)&&validId(i.attempt_id)&&rev(i.expected_revision);
 const checkRunning=(s,a,i,auth)=>current(s,i)&&a?.status==='running'&&Number(a.expected_revision)===i.expected_revision&&Number(a.permission_epoch)===auth.permission_epoch;
 async function applyPatch(proof,conversation,i,makeOps,includeControls=false){
  if(!validKey(i))return res('invalid');
  return run(proof,conversation,async(tx,p,s,auth)=>{
   const a=await getAttempt(tx,p,i.turn_id,i.attempt_id);if(!checkRunning(s,a,i,auth))return res('stale');
   const t=await getTurn(tx,p,i.turn_id);if(!t)return res('not_current');
   const ops=await makeOps({tx,auth,turn:t,context:s.context}); // internal verifier
   if(!Array.isArray(ops)||ops.length>12||ops.some(o=>!validId(o?.op_id)))return res('invalid_patch');
   const controls=ctx=>includeControls?{verified_control_kinds:[...new Set((ctx.constraints??[]).filter(x=>x.active===true&&x.source_ref===t.user_message_id).map(x=>x.kind))]}:{};
   if(!ops.length)return res('no_change',{revision:Number(s.revision),...controls(s.context)});
   const dup=(await tx.query(`SELECT op_id FROM ${opTable} WHERE account_id=$1 AND conversation_id=$2 AND op_id=ANY($3::uuid[])`,[...p,ops.map(o=>o.op_id)])).rows;
   const ctx=s.context;
   const state={...ctx,account_id:p[0],conversation_id:p[1],permission_epoch:auth.permission_epoch,revision:Number(s.revision),active_turn_id:s.active_turn_id,
    turns:[{turn_id:t.turn_id,user_message_id:t.user_message_id,text:t.user_text,status:t.status}],attempts:[{attempt_id:a.attempt_id,turn_id:a.turn_id,expected_revision:Number(a.expected_revision),status:a.status}],applied_op_ids:dup.map(r=>r.op_id)};
   const changed=applyUserPatch(state,auth,i,ops);if(changed.status!=='applied')return res(changed.status);
   const v=changed.revision;
   const {topic_id,topic_summary,goal,facts,unknowns,constraints,suppressed_refs,status}=changed.state;
   const contextText=json({topic_id,topic_summary,goal,facts,unknowns,constraints,suppressed_refs,status});
   // Candidate technical storage bound: never silently drop accepted facts.
   if(Buffer.byteLength(contextText,'utf8')>16000)return res('state_limit');
   for(const o of ops)await tx.query(`INSERT INTO ${opTable}(account_id,conversation_id,op_id,turn_id,applied_revision) VALUES($1,$2,$3,$4,$5)`,[...p,o.op_id,i.turn_id,v]);
   await tx.query(`UPDATE ${stateTable} SET context=$3::jsonb,revision=$4,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,contextText,v]);
   await tx.query(`UPDATE ${attemptTable} SET expected_revision=$5 WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND attempt_id=$4`,[...p,i.turn_id,i.attempt_id,v]);
   return res('applied',{revision:v,...controls(changed.state)});
  });
 }
 return Object.freeze({
 async read(proof,conversation){
  return run(proof,conversation,async(_tx,_p,s)=>res('ready',{revision:Number(s.revision),context:s.context}));
 },
 async readTurn(proof,conversation,requestId){
  if(!validId(requestId))return res('invalid');
  return run(proof,conversation,async(tx,p,s)=>{
   const t=(await tx.query(`SELECT turn_id,request_id,user_message_id,user_text,status,assistant_message_id,assistant_text FROM ${turnTable} WHERE account_id=$1 AND conversation_id=$2 AND request_id=$3`,[...p,requestId])).rows[0];
   if(!t)return res('not_current');
   const a=(await tx.query(`SELECT attempt_id,status FROM ${attemptTable} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 ORDER BY (status='running') DESC,started_at DESC,attempt_id DESC LIMIT 1`,[...p,t.turn_id])).rows[0];
   return res('ready',{revision:Number(s.revision),turn_id:t.turn_id,user_message_id:t.user_message_id,user_text:t.user_text,
     turn_status:a?.status==='running'?'pending':t.status,
     ...(t.status==='committed'?{assistant_message_id:t.assistant_message_id,answer_text:t.assistant_text}:{}),
     canRetry:t.status==='failed'&&a?.status==='failed'&&s.active_turn_id===t.turn_id});
  });
 },
 async accept(proof,conversation,i){
  if(!i||![i.turn_id,i.request_id,i.user_message_id].every(validId)||!text(i.user_text,1200)||!rev(i.expected_revision))return res('invalid');
  return run(proof,conversation,async(tx,p,s)=>{
   const prior=(await tx.query(`SELECT turn_id,user_text,status FROM ${turnTable} WHERE account_id=$1 AND conversation_id=$2 AND request_id=$3`,[...p,i.request_id])).rows[0];
   if(prior)return res(prior.user_text===i.user_text?'already_accepted':'conflict',prior.user_text===i.user_text?{turn_id:prior.turn_id,turn_status:prior.status,revision:Number(s.revision)}:{});
   if(Number(s.revision)!==i.expected_revision)return res('stale');
   const active=(await tx.query(`SELECT 1 FROM ${attemptTable} WHERE account_id=$1 AND conversation_id=$2 AND status='running'`,p)).rows.length;
   if(active)return res('in_flight');
   const next=Number(s.revision)+1;
   const inserted=(await tx.query(`INSERT INTO ${turnTable}(account_id,conversation_id,turn_id,request_id,user_message_id,user_text,status,accept_revision) VALUES($1,$2,$3,$4,$5,$6,'accepted',$7) ON CONFLICT DO NOTHING RETURNING turn_id`,[...p,i.turn_id,i.request_id,i.user_message_id,i.user_text,next])).rows[0];
   if(!inserted)return res('conflict');
   await tx.query(`UPDATE ${stateTable} SET active_turn_id=$3,revision=$4,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,i.turn_id,next]);
   return res('accepted',{turn_id:i.turn_id,revision:next});
  },{create:i.expected_revision===0});
 },
 async begin(proof,conversation,i){
  if(!validKey(i)||typeof i.manual_retry!=='boolean')return res('invalid');
  return run(proof,conversation,async(tx,p,s,auth)=>{
   if(!current(s,i))return res('stale');
   const t=await getTurn(tx,p,i.turn_id);if(!t||!['accepted','failed'].includes(t.status))return res('not_current');
   const existing=await getAttempt(tx,p,i.turn_id,i.attempt_id);if(existing)return res('already_started',{attempt_status:existing.status});
   const prior=(await tx.query(`SELECT count(*)::int n FROM ${attemptTable} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3`,[...p,i.turn_id])).rows[0].n;
   if((prior===0&&i.manual_retry)||(prior>0&&(!i.manual_retry||t.status!=='failed')))return res('retry_not_authorized');
   const row=(await tx.query(`INSERT INTO ${attemptTable}(account_id,conversation_id,turn_id,attempt_id,expected_revision,permission_epoch,status) VALUES($1,$2,$3,$4,$5,$6,'running') ON CONFLICT DO NOTHING RETURNING attempt_id`,[...p,i.turn_id,i.attempt_id,i.expected_revision,auth.permission_epoch])).rows[0];
   return row?res('started',{attempt_id:i.attempt_id}):res('in_flight');
  });
 },
 async fail(proof,conversation,i){
  if(!validKey(i))return res('invalid');
  return run(proof,conversation,async(tx,p,s,auth)=>{
   const a=await getAttempt(tx,p,i.turn_id,i.attempt_id);if(!checkRunning(s,a,i,auth))return res('stale');
   await tx.query(`UPDATE ${attemptTable} SET status='failed',finished_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND attempt_id=$4`,[...p,i.turn_id,i.attempt_id]);
   await tx.query(`UPDATE ${turnTable} SET status='failed' WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3`,[...p,i.turn_id]);
   const next=Number(s.revision)+1;
   await tx.query(`UPDATE ${stateTable} SET revision=$3,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,next]);
   return res('failed',{revision:next,canRetry:true});
  });
 },
 async patch(proof,conversation,i,proposal){return applyPatch(proof,conversation,i,args=>validatePatch({...args,proposal}));},
 async patchExplicitControls(proof,conversation,i){return applyPatch(proof,conversation,i,validateExplicitControls,true);},
 // Explicit control from trusted app adapter; never accept frontend/model boolean.
 async cancel(proof,conversation,i,control){
  if(!validKey(i))return res('invalid');
  return run(proof,conversation,async(tx,p,s,auth)=>{
   const a=await getAttempt(tx,p,i.turn_id,i.attempt_id);if(!checkRunning(s,a,i,auth))return res('stale');
   const t=await getTurn(tx,p,i.turn_id);
   if(await validateControl({tx,auth,turn:t,control})!==true)return res('denied');
   await tx.query(`UPDATE ${attemptTable} SET status='cancelled',finished_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND attempt_id=$4`,[...p,i.turn_id,i.attempt_id]);
   await tx.query(`UPDATE ${turnTable} SET status='cancelled' WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3`,[...p,i.turn_id]);
   const next=Number(s.revision)+1;
   await tx.query(`UPDATE ${stateTable} SET active_turn_id=NULL,revision=$3,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,next]);
   return res('cancelled',{revision:next});
  });
 },
 // Authorization service alone may reconcile a new epoch. Clear derived
 // context conservatively; historical text is governed by its separate ACL.
 async reconcileEpoch(proof,conversation){
  if(!validId(conversation))return res('invalid');
  return transaction(async tx=>{
   const auth=await authorize(tx,proof,conversation);
   if(!auth||!validId(auth.account_id)||auth.conversation_id!==conversation||
      !rev(auth.permission_epoch)||auth.allow_epoch_reconcile!==true)return res('denied');
   const p=[auth.account_id,conversation];
   const s=(await tx.query(`SELECT permission_epoch::text,revision::text,active_turn_id FROM ${stateTable} WHERE account_id=$1 AND conversation_id=$2 FOR UPDATE`,p)).rows[0];
   if(!s)return res('not_current');
   if(!rev(Number(s.revision))||!rev(Number(s.permission_epoch)))return res('invalid_state');
   if(auth.permission_epoch<=Number(s.permission_epoch))return res('no_change',{revision:Number(s.revision)});
   await tx.query(`UPDATE ${attemptTable} SET status='cancelled',finished_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2 AND status='running'`,p);
   if(s.active_turn_id)await tx.query(`UPDATE ${turnTable} SET status='cancelled' WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND status IN ('accepted','failed')`,[...p,s.active_turn_id]);
   const v=Number(s.revision)+1;
   const empty={topic_id:null,topic_summary:null,goal:null,facts:[],unknowns:[],constraints:[],suppressed_refs:[],status:'open'};
   await tx.query(`UPDATE ${stateTable} SET context=$3::jsonb,permission_epoch=$4,revision=$5,active_turn_id=NULL,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,json(empty),auth.permission_epoch,v]);
   return res('reconciled',{revision:v});
  });
 },
 async commit(proof,conversation,i,providerResult){
  if(!validKey(i)||!validId(i.assistant_message_id))return res('invalid');
  try{
   return await run(proof,conversation,async(tx,p,s,auth)=>{
    const t=await getTurn(tx,p,i.turn_id);if(!t)return res('not_current');
    if(t.status==='committed')return res(t.committed_attempt_id===i.attempt_id?'already_committed':'stale',t.committed_attempt_id===i.attempt_id?{assistant_message_id:t.assistant_message_id,answer_text:t.assistant_text,revision:Number(s.revision)}:{});
    const a=await getAttempt(tx,p,i.turn_id,i.attempt_id);if(!checkRunning(s,a,i,auth))return res('stale');
    const valid=await validateResponse({tx,auth,turn:t,context:s.context,providerResult});
    if(!valid||!text(valid.answer_text,900))return res('invalid_response');
    // history append must use this tx and throw on persistence failure.
    const projected=await appendHistoryTx(tx,p[0],p[1],{requestId:t.request_id,userText:t.user_text,assistantText:valid.answer_text},proof);
    if(projected?.status!=='stored')throw Error('history projection failed');
    const metadata=valid.provider_metadata??{};
    const safeMeta=x=>typeof x==='string'&&x.length<=256&&!/[\u0000-\u001f\u007f]/u.test(x)?x:null;
    const tokens=x=>Number.isSafeInteger(x)&&x>=0?x:null;
    await tx.query(`UPDATE ${attemptTable} SET status='committed',finished_at=clock_timestamp(),provider_request_id=$5,provider_model=$6,input_tokens=$7,output_tokens=$8 WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND attempt_id=$4`,[...p,i.turn_id,i.attempt_id,safeMeta(metadata.request_id),safeMeta(metadata.model),tokens(metadata.input_tokens),tokens(metadata.output_tokens)]);
    await tx.query(`UPDATE ${turnTable} SET status='committed',assistant_message_id=$5,assistant_text=$6,committed_attempt_id=$4,committed_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3`,[...p,i.turn_id,i.attempt_id,i.assistant_message_id,valid.answer_text]);
    const next=Number(s.revision)+1;await tx.query(`UPDATE ${stateTable} SET active_turn_id=NULL,revision=$3,updated_at=clock_timestamp() WHERE account_id=$1 AND conversation_id=$2`,[...p,next]);
    return res('committed',{revision:next,assistant_message_id:i.assistant_message_id,answer_text:valid.answer_text});
   });
  }catch{return res('storage_failed',{canRetry:false});}
 },
 });
}
