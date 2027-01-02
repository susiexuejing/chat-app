// Shared provenance boundary for EF425/426/427. No app wiring / model calls.
// The source text is read from the original persisted USER logical turn PLUS
// the existent successful chat history projection, never from model metadata.
import {createHash,randomUUID} from 'node:crypto';
const S='ef_quiz_account_dev',sources=S+'.cognition_source',revokes=S+'.cognition_source_revocation',cleanup=S+'.cognition_source_cleanup',turns=S+'.chat_logical_turn',history=S+'.chat_history_turn';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
const purposeAllowed=p=>['memory_extract','personalize_chat','mode_path_analysis'].includes(p);
const out=(status,data={})=>({status,...data});
export function createSourceGate({authorizePurpose,authorizeWithdrawal}={}){
 if(![authorizePurpose,authorizeWithdrawal].every(x=>typeof x==='function'))throw Error('trusted authorization dependencies required');
 // No source creation for drafts/failed attempts, missing history, cross-account,
 // or assistant text. Account, conversation & logical turn IDs are all verified.
 // The real DEV account role has SELECT-only existing history turns; locking h
 // would require UPDATE privileges and would force an unsafe legacy ACL grant.
 // Lock the logical turn instead; source read rechecks the immutable projection
 // after acquiring the source lock, and again per later disclosure.
 async function original(tx,a,conversation,turn,message,lockWrite=false){
  if(![a,conversation,turn,message].every(uuid))return null;
  const {rows}=await tx.query(`SELECT t.user_text,to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM ${turns} t JOIN ${history} h ON h.account_id=t.account_id AND h.conversation_id=t.conversation_id AND h.request_id=t.request_id AND h.user_text=t.user_text AND h.assistant_text=t.assistant_text
    WHERE t.account_id=$1 AND t.conversation_id=$2 AND t.turn_id=$3 AND t.user_message_id=$4 AND t.status='committed' ${lockWrite?'FOR UPDATE OF t':'FOR SHARE OF t'}`,[a,conversation,turn,message]);
  return rows.length===1?rows[0]:null;
 }
 const invalidated=async(tx,a,m,start,end)=>(await tx.query(`SELECT 1 FROM ${revokes} WHERE account_id=$1 AND message_id=$2 AND span_start<$4 AND span_end>$3 LIMIT 1`,[a,m,start,end])).rows.length>0;
 async function validSource(tx,auth,sourceRef,purpose){
  if(!uuid(auth?.account_id)||!uuid(sourceRef)||!purposeAllowed(purpose))return null;
  const a=auth.account_id;let r=(await tx.query(`SELECT account_id,source_ref,conversation_id,turn_id,message_id,span_start,span_end,source_version,quote_hash,status FROM ${sources} WHERE account_id=$1 AND source_ref=$2`,[a,sourceRef])).rows[0];
  if(!r||r.status!=='active'||await invalidated(tx,a,r.message_id,r.span_start,r.span_end))return null;
  if(await authorizePurpose(tx,auth,purpose,r)!==true)return null;
  const parent=await original(tx,a,r.conversation_id,r.turn_id,r.message_id);
  const current=(await tx.query(`SELECT status FROM ${sources} WHERE account_id=$1 AND source_ref=$2 FOR SHARE`,[a,sourceRef])).rows[0];
  if(!current||current.status!=='active'||await invalidated(tx,a,r.message_id,r.span_start,r.span_end))return null;
  const latest=await original(tx,a,r.conversation_id,r.turn_id,r.message_id);
  if(parent===null||latest===null||latest.user_text!==parent.user_text||r.source_version!=='u-v1:'+hash(latest.user_text))return null;
  const chars=[...latest.user_text];if(r.span_end>chars.length)return null;
  const quote=chars.slice(r.span_start,r.span_end).join('');if(hash(quote)!==r.quote_hash)return null;
  return {...r,role:'user',quote,created_at:parent.created_at};
 }
 return Object.freeze({
 async register(tx,auth,i,purpose){
  if(!uuid(auth?.account_id)||!i||![i.conversation_id,i.turn_id,i.message_id].every(uuid)||!purposeAllowed(purpose)||
     !Number.isSafeInteger(i.span_start)||!Number.isSafeInteger(i.span_end)||i.span_start<0||i.span_end<=i.span_start)return out('invalid');
  const a=auth.account_id;
  if(await authorizePurpose(tx,auth,purpose,i)!==true)return out('denied');
  const raw=await original(tx,a,i.conversation_id,i.turn_id,i.message_id,true);if(raw===null)return out('not_found');
  const chars=[...raw.user_text];if(i.span_end>chars.length||i.span_end-i.span_start>600||await invalidated(tx,a,i.message_id,i.span_start,i.span_end))return out('denied');
  // Version is generated from stored original, never from a model-provided value.
  const version='u-v1:'+hash(raw.user_text),quote=chars.slice(i.span_start,i.span_end).join(''),quoteHash=hash(quote);
  const existing=(await tx.query(`SELECT source_ref,status FROM ${sources} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND message_id=$4 AND span_start=$5 AND span_end=$6 AND source_version=$7`,[a,i.conversation_id,i.turn_id,i.message_id,i.span_start,i.span_end,version])).rows[0];
  if(existing)return existing.status==='active'?out('already_registered',{source_ref:existing.source_ref,source_version:version,quote_hash:quoteHash}):out('denied');
  const ref=randomUUID();
  await tx.query(`INSERT INTO ${sources}(account_id,source_ref,conversation_id,turn_id,message_id,span_start,span_end,source_version,quote_hash,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'active')`,[a,ref,i.conversation_id,i.turn_id,i.message_id,i.span_start,i.span_end,version,quoteHash]);
  return out('registered',{source_ref:ref,source_version:version,quote_hash:quoteHash});
 },
 async validate(tx,auth,claim,purpose){
  if(!claim||!uuid(claim.source_ref))return null;
  const source=await validSource(tx,auth,claim.source_ref,purpose);
  if(!source||claim.source_version!==source.source_version||claim.quote_hash!==source.quote_hash)return null;
  return source; // only trusted internal gate, not model payload
 },
 async checkBundle(tx,auth,refs,purpose){
  if(!Array.isArray(refs)||!refs.length||refs.length>30)return false;
  for(const r of refs)if(!await validSource(tx,auth,r?.source_ref,purpose).then(s=>s&&s.source_version===r.source_version&&s.quote_hash===r.quote_hash))return false;
  return true;
 },
 async withdraw(tx,auth,sourceRef,control){
  if(!uuid(auth?.account_id)||!uuid(sourceRef)||!['suppress','delete_derived'].includes(control?.mode)||await authorizeWithdrawal(tx,auth,control)!==true)return out('denied');
  const a=auth.account_id;
  const r=(await tx.query(`SELECT conversation_id,turn_id,message_id,span_start,span_end,status FROM ${sources} WHERE account_id=$1 AND source_ref=$2`,[a,sourceRef])).rows[0];
  if(!r)return out('not_found');
  const lock=(await tx.query(`SELECT 1 FROM ${turns} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 FOR UPDATE`,[a,r.conversation_id,r.turn_id])).rows[0];if(!lock)return out('not_found');
  const live=(await tx.query(`SELECT status FROM ${sources} WHERE account_id=$1 AND source_ref=$2 FOR UPDATE`,[a,sourceRef])).rows[0];
  if(!live)return out('not_found');
  await tx.query(`INSERT INTO ${revokes}(account_id,message_id,span_start,span_end) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[a,r.message_id,r.span_start,r.span_end]);
  // Block overlapping re-extraction under a second source ref; preserve disjoint
  // spans, unrelated users and original history under its own retention policy.
  const overlap=(await tx.query(`UPDATE ${sources} SET status='withdrawn' WHERE account_id=$1 AND message_id=$2 AND span_start<$4 AND span_end>$3 RETURNING source_ref`,[a,r.message_id,r.span_start,r.span_end])).rows;
  for(const ref of overlap)for(const target of ['memory','pattern'])await tx.query(`INSERT INTO ${cleanup}(account_id,source_ref,target,action,state) VALUES($1,$2,$3,$4,'pending') ON CONFLICT DO NOTHING`,[a,ref.source_ref,target,control.mode]);
  const count=(await tx.query(`SELECT count(*)::int n FROM ${cleanup} WHERE account_id=$1 AND source_ref=ANY($2::uuid[]) AND state<>'completed'`,[a,overlap.map(x=>x.source_ref)])).rows[0].n;
  return out('withdrawn',{historical_chat_preserved:true,derived_cleanup_pending:count>0,pending_jobs:count});
 }
 });
}
