// EF426 candidate: local DB service; no live model, external vector service, or app wiring.
// Auth, consent, actual source ownership/semantic validation are trusted server callbacks.
import {createHash} from 'node:crypto';
const S='ef_quiz_account_dev',st=S+'.memory_account_state',g=S+'.memory_grant',m=S+'.personal_memory',src=S+'.memory_source',v=S+'.memory_version',ix=S+'.memory_index',jobs=S+'.memory_job',tomb=S+'.memory_tombstone';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),rev=x=>Number.isSafeInteger(x)&&x>=0;
const text=(x,n)=>typeof x==='string'&&x.trim()&&[...x].length<=n;
const cats=new Set(['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background']);
const sens=new Set(['ordinary','sensitive']);const purpose=new Set(['personalize_chat','memory_extract','mode_path_analysis']);
const out=(status,data={})=>({status,...data});
const dates=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const ary=(x,max,check)=>Array.isArray(x)&&x.length<=max&&new Set(x).size===x.length&&x.every(check);
export function createPersonalMemoryStore({transaction,authorize,validateConsent,validateSource,validateControl,validateJobSources,checkCurrentSources,validateCompletion=async()=>false}={}){
 if(![transaction,authorize,validateConsent,validateSource,validateControl,validateJobSources,checkCurrentSources,validateCompletion].every(x=>typeof x==='function'))throw TypeError('missing trusted dependency');
 async function run(proof,fn,{create=false,readOnly=false}={}){
  return transaction(async tx=>{
   const auth=await authorize(tx,proof);if(!auth||!id(auth.account_id))return out('denied');
   const account=auth.account_id;
   // The live chat reader is SELECT-only. Concurrent memory control and
   // cleanup writers take the matching exclusive per-account advisory lock.
   await tx.query(`SELECT pg_advisory_xact_lock${readOnly?'_shared':''}(hashtextextended($1,426))`,[account]);
   if(create)await tx.query(`INSERT INTO ${st}(account_id) VALUES($1) ON CONFLICT DO NOTHING`,[account]);
   const state=(await tx.query(`SELECT revision::text,permission_epoch::text,personalization_enabled FROM ${st} WHERE account_id=$1 ${readOnly?'':'FOR UPDATE'}`,[account])).rows[0];
   if(!state)return out('denied');
   const s={revision:Number(state.revision),epoch:Number(state.permission_epoch),enabled:state.personalization_enabled};
   if(!rev(s.revision)||!rev(s.epoch))return out('invalid_state');return fn(tx,account,s,auth);
  });
 }
 const current=(s,i)=>s.revision===i.expected_revision&&s.epoch===i.permission_epoch;
 const bump=async(tx,a,s,{epoch=false,enabled=s.enabled}={})=>{
  const next={revision:s.revision+1,permission_epoch:s.epoch+(epoch?1:0)};
  if(epoch||enabled!==s.enabled)await tx.query(`UPDATE ${st} SET revision=$2,permission_epoch=$3,personalization_enabled=$4 WHERE account_id=$1`,[a,next.revision,next.permission_epoch,enabled]);
  else await tx.query(`UPDATE ${st} SET revision=$2 WHERE account_id=$1`,[a,next.revision]);return next;
 };
 const grant=async(tx,a,gid,p)=>(await tx.query(`SELECT * FROM ${g} WHERE account_id=$1 AND grant_id=$2 AND purpose=$3 AND status='active' AND (expires_at IS NULL OR expires_at>clock_timestamp())`,[a,gid,p])).rows[0];
 const allowed=(gr,c)=>gr&&gr.category_scope.includes(c.category)&&gr.sensitivity_scope.includes(c.sensitivity)&&(!gr.source_scope||gr.source_scope.includes(c.source.source_ref));
 const blocked=async(tx,a,c)=>(await tx.query(`SELECT 1 FROM ${tomb} WHERE account_id=$1 AND ((target_kind='memory_key' AND target_ref=$2) OR (target_kind='source_ref' AND target_ref=$3) OR (target_kind='category' AND target_ref=$4) OR target_kind='personalization') LIMIT 1`,[a,c.memory_key,c.source.source_ref,c.category])).rows.length>0;
 const checkCandidate=async(tx,auth,proposal)=>{
  const c=await validateSource(tx,auth,proposal); // server verifies underlying message+content, no model authority
  if(!c||!id(c.memory_id)||!hash(c.memory_key)||!cats.has(c.category)||!sens.has(c.sensitivity)||
     !['user_report','user_confirmed','externally_verified'].includes(c.origin)||!['exact','day','month','year','approx','unknown'].includes(c.temporal_precision)||
     !c.value||typeof c.value!=='object'||Array.isArray(c.value)||Buffer.byteLength(JSON.stringify(c.value))>4000||
     !dates(c.observed_at)||c.valid_from&&!dates(c.valid_from)||c.valid_to&&!dates(c.valid_to)||!text(c.excerpt,600))return null;
  const p=c.source;if(!p||p.account_id!==auth.account_id||!['user','verified_record'].includes(p.role)||![p.source_ref,p.conversation_id,p.turn_id,p.message_id].every(id)||!hash(p.quote_hash)||!text(p.source_version,100)||!text(p.quote,1200)||!p.quote.includes(c.excerpt)||createHash('sha256').update(p.quote,'utf8').digest('hex')!==p.quote_hash)return null;
  if(c.origin==='user_confirmed'&&p.confirmed!==true||c.origin==='externally_verified'&&p.role!=='verified_record'||c.origin==='user_report'&&p.role!=='user')return null;
  return c;
 };
 async function insertVersion(tx,a,c,version,change,sEpoch){
  const p=c.source;
  await tx.query(`INSERT INTO ${src}(account_id,memory_id,memory_version,source_ref,conversation_id,turn_id,message_id,source_version,quote_hash,source_visibility) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'active')`,[a,c.memory_id,version,p.source_ref,p.conversation_id,p.turn_id,p.message_id,p.source_version,p.quote_hash]);
  await tx.query(`INSERT INTO ${v}(account_id,memory_id,version,change_kind,permission_epoch) VALUES($1,$2,$3,$4,$5)`,[a,c.memory_id,version,change,sEpoch]);
  await tx.query(`INSERT INTO ${ix}(account_id,memory_id,memory_version,search_text,permission_epoch) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,memory_id) DO UPDATE SET memory_version=excluded.memory_version,search_text=excluded.search_text,permission_epoch=excluded.permission_epoch`,[a,c.memory_id,version,c.excerpt,sEpoch]);
 }
 const putTomb=async(tx,a,kind,ref,e,why)=>tx.query(`INSERT INTO ${tomb}(account_id,target_kind,target_ref,revoke_epoch,reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET revoke_epoch=excluded.revoke_epoch,reason=excluded.reason`,[a,kind,ref,e,why]);
 return Object.freeze({
 async grant(proof,proposal){
  return run(proof,async(tx,a,s,auth)=>{
   const c=await validateConsent(tx,auth,proposal);
   if(!c||!id(c.grant_id)||!id(c.consent_source_ref)||!purpose.has(c.purpose)||!ary(c.category_scope,7,x=>cats.has(x))||!c.category_scope.length||!ary(c.sensitivity_scope,2,x=>sens.has(x))||!c.sensitivity_scope.length||c.source_scope!=null&&!ary(c.source_scope,100,id)||c.expires_at!=null&&!dates(c.expires_at))return out('denied');
   // Reauthorization of suspended personalization needs explicit later workflow.
   if(c.purpose==='personalize_chat'&&(await tx.query(`SELECT 1 FROM ${tomb} WHERE account_id=$1 AND target_kind='personalization' LIMIT 1`,[a])).rows.length)return out('regrant_requires_review');
   const r=await tx.query(`INSERT INTO ${g}(account_id,grant_id,purpose,category_scope,sensitivity_scope,source_scope,consent_source_ref,expires_at,status,permission_epoch) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'active',$9) ON CONFLICT DO NOTHING RETURNING grant_id`,[a,c.grant_id,c.purpose,c.category_scope,c.sensitivity_scope,c.source_scope??null,c.consent_source_ref,c.expires_at??null,s.epoch]);
   if(!r.rows.length)return out('conflict');
   return out('granted',await bump(tx,a,s,{enabled:s.enabled||c.purpose==='personalize_chat'}));
  },{create:true});
 },
 async enqueue(proof,i){
  if(!i||!id(i.job_id)||!id(i.grant_id)||!hash(i.dedup_key)||!ary(i.source_turn_ids,20,id)||!i.source_turn_ids.length)return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   const gr=await grant(tx,a,i.grant_id,'memory_extract');if(!gr)return out('denied');
   if((await tx.query(`SELECT 1 FROM ${tomb} WHERE account_id=$1 AND target_kind='personalization' LIMIT 1`,[a])).rows.length)return out('denied');
   if(await validateJobSources(tx,auth,i.source_turn_ids,gr)!==true)return out('denied');
   const old=(await tx.query(`SELECT job_id,state FROM ${jobs} WHERE account_id=$1 AND dedup_key=$2`,[a,i.dedup_key])).rows[0];if(old)return out('duplicate',{job_id:old.job_id});
   await tx.query(`INSERT INTO ${jobs}(account_id,job_id,dedup_key,grant_id,base_revision,permission_epoch,source_turn_ids,state) VALUES($1,$2,$3,$4,$5,$6,$7,'queued')`,[a,i.job_id,i.dedup_key,i.grant_id,s.revision,s.epoch,i.source_turn_ids]);return out('queued',{job_id:i.job_id});
  });
 },
 async save(proof,i,proposal){
  if(!i||!id(i.grant_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   const gr=await grant(tx,a,i.grant_id,'memory_extract');if(!gr)return out('denied');
   const c=await checkCandidate(tx,auth,proposal);if(!c||!allowed(gr,c)||await blocked(tx,a,c))return out('denied');
   if(i.job_id){
    if(!id(i.job_id))return out('invalid');
    const job=(await tx.query(`SELECT * FROM ${jobs} WHERE account_id=$1 AND job_id=$2 FOR UPDATE`,[a,i.job_id])).rows[0];
    if(!job||job.grant_id!==i.grant_id||!['queued','running'].includes(job.state)||Number(job.base_revision)!==s.revision||Number(job.permission_epoch)!==s.epoch||!job.source_turn_ids.includes(c.source.turn_id))return out('stale');
   }
   const old=(await tx.query(`SELECT memory_id,current_version::text,excerpt,status FROM ${m} WHERE account_id=$1 AND memory_key=$2`,[a,c.memory_key])).rows[0];
   if(old){
    if(old.status!=='active'||old.excerpt!==c.excerpt)return out('conflict');
    if(i.job_id)await tx.query(`UPDATE ${jobs} SET state='completed' WHERE account_id=$1 AND job_id=$2`,[a,i.job_id]);
    return out('already_exists',{memory_id:old.memory_id,version:Number(old.current_version)});
   }
   await tx.query(`INSERT INTO ${m}(account_id,memory_id,memory_key,category,subtype,value,excerpt,origin,observed_at,valid_from,valid_to,temporal_precision,sensitivity,status,current_version,permission_epoch,grant_id) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,'active',1,$14,$15)`,[a,c.memory_id,c.memory_key,c.category,c.subtype??null,JSON.stringify(c.value),c.excerpt,c.origin,c.observed_at,c.valid_from??null,c.valid_to??null,c.temporal_precision,c.sensitivity,s.epoch,i.grant_id]);
   await insertVersion(tx,a,c,1,'created',s.epoch);
   if(i.job_id)await tx.query(`UPDATE ${jobs} SET state='completed' WHERE account_id=$1 AND job_id=$2`,[a,i.job_id]);
   return out('created',{memory_id:c.memory_id,version:1,...await bump(tx,a,s)});
  });
 },
 async completeWithoutCandidate(proof,i,receipt){
  if(!i||!id(i.job_id)||!id(i.grant_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   const gr=await grant(tx,a,i.grant_id,'memory_extract');if(!gr)return out('denied');
   if((await tx.query(`SELECT 1 FROM ${tomb} WHERE account_id=$1 AND target_kind='personalization' LIMIT 1`,[a])).rows.length)return out('denied');
   const j=(await tx.query(`SELECT * FROM ${jobs} WHERE account_id=$1 AND job_id=$2 FOR UPDATE`,[a,i.job_id])).rows[0];
   if(!j||j.grant_id!==i.grant_id||j.state!=='running'||Number(j.base_revision)!==s.revision||Number(j.permission_epoch)!==s.epoch)return out('stale');
   if(await validateJobSources(tx,auth,j.source_turn_ids,gr)!==true||await validateCompletion(tx,auth,j,receipt)!==true)return out('denied');
   await tx.query(`UPDATE ${jobs} SET state='skipped' WHERE account_id=$1 AND job_id=$2`,[a,i.job_id]);
   return out('no_candidate',{revision:s.revision,permission_epoch:s.epoch});
  });
 },
 async retrieve(proof,i){
  if(!i||!id(i.grant_id)||!ary(i.terms,6,x=>text(x,60))||!ary(i.categories,7,x=>cats.has(x))||!Number.isInteger(i.max_items)||i.max_items<1||i.max_items>2||!Number.isInteger(i.max_utf8_bytes)||i.max_utf8_bytes<1||i.max_utf8_bytes>1600)return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');if(!s.enabled)return out('denied');
   const gr=await grant(tx,a,i.grant_id,'personalize_chat');if(!gr)return out('denied');
   if(!i.terms.length||!i.categories.length)return out('no_match',{items:[]});
   const categories=i.categories.filter(x=>gr.category_scope.includes(x));if(!categories.length)return out('denied');
   const rows=(await tx.query(`SELECT p.memory_id,p.current_version::text,p.excerpt,p.origin,p.category,p.sensitivity,p.grant_id,
      ARRAY(SELECT r.source_ref FROM ${src} r WHERE r.account_id=p.account_id AND r.memory_id=p.memory_id AND r.memory_version=p.current_version AND r.source_visibility='active' ORDER BY r.source_ref) refs,
      (SELECT jsonb_agg(jsonb_build_object('source_ref',r.source_ref,'source_version',r.source_version,'quote_hash',r.quote_hash) ORDER BY r.source_ref) FROM ${src} r WHERE r.account_id=p.account_id AND r.memory_id=p.memory_id AND r.memory_version=p.current_version AND r.source_visibility='active') source_evidence
      FROM ${m} p JOIN ${ix} x ON x.account_id=p.account_id AND x.memory_id=p.memory_id AND x.memory_version=p.current_version
      JOIN ${g} sg ON sg.account_id=p.account_id AND sg.grant_id=p.grant_id AND sg.status='active' AND (sg.expires_at IS NULL OR sg.expires_at>clock_timestamp())
      WHERE p.account_id=$1 AND p.status='active' AND p.category=ANY($2::text[]) AND p.sensitivity=ANY($3::text[])
      AND (p.valid_from IS NULL OR p.valid_from<=clock_timestamp()) AND (p.valid_to IS NULL OR p.valid_to>clock_timestamp())
      AND EXISTS (SELECT 1 FROM unnest($4::text[]) AS term WHERE strpos(lower(x.search_text),lower(term))>0)
      AND NOT EXISTS(SELECT 1 FROM ${tomb} z WHERE z.account_id=p.account_id AND ((z.target_kind='memory_key' AND z.target_ref=p.memory_key) OR (z.target_kind='category' AND z.target_ref=p.category) OR z.target_kind='personalization'))
      ORDER BY p.observed_at DESC,p.memory_id LIMIT 8`,[a,categories,gr.sensitivity_scope,i.terms])).rows;
   let bytes=0;const items=[];
   for(const r of rows){
    if(!r.refs.length||gr.source_scope&&!r.refs.every(ref=>gr.source_scope.includes(ref)))continue;
    if(await checkCurrentSources(tx,auth,r.source_evidence,r.memory_id,Number(r.current_version))!==true)continue;
    const n=Buffer.byteLength(r.excerpt,'utf8');if(bytes+n>i.max_utf8_bytes)continue;
    bytes+=n;items.push({memory_id:r.memory_id,version:Number(r.current_version),excerpt:r.excerpt,origin:r.origin,source_refs:r.refs});
    if(items.length===i.max_items)break;
   }
   return out(items.length?'found':'no_match',{items,revision:s.revision,permission_epoch:s.epoch});
  },{readOnly:true});
 },
 async correct(proof,i,proposal){
  if(!i||![i.memory_id,i.grant_id].every(id)||!rev(i.base_version))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   const old=(await tx.query(`SELECT * FROM ${m} WHERE account_id=$1 AND memory_id=$2 AND status='active' FOR UPDATE`,[a,i.memory_id])).rows[0];
   if(!old)return out('not_found');if(Number(old.current_version)!==i.base_version)return out('conflict');
   if(await validateControl(tx,auth,i)!==true)return out('denied');
   const gr=await grant(tx,a,i.grant_id,'memory_extract');const c=await checkCandidate(tx,auth,proposal);
   if(!c||c.memory_id!==i.memory_id||c.memory_key!==old.memory_key||c.category!==old.category||!allowed(gr,c)||await blocked(tx,a,c))return out('denied');
   const next=i.base_version+1;
   await tx.query(`UPDATE ${src} SET source_visibility='withdrawn' WHERE account_id=$1 AND memory_id=$2`,[a,i.memory_id]);
   await tx.query(`UPDATE ${m} SET value=$3::jsonb,excerpt=$4,origin=$5,current_version=$6,sensitivity=$7,grant_id=$8,observed_at=$9,valid_from=$10,valid_to=$11,temporal_precision=$12,subtype=$13 WHERE account_id=$1 AND memory_id=$2`,[a,i.memory_id,JSON.stringify(c.value),c.excerpt,c.origin,next,c.sensitivity,i.grant_id,c.observed_at,c.valid_from??null,c.valid_to??null,c.temporal_precision,c.subtype??null]);
   await insertVersion(tx,a,c,next,'corrected',s.epoch);
   return out('corrected',{memory_id:i.memory_id,version:next,...await bump(tx,a,s)});
  });
 },
 async withdraw(proof,i){
  if(!i||i.delete_history===true||!['memory','category','personalization','source'].includes(i.target_kind)||!['suppress','delete'].includes(i.action)||['memory','source'].includes(i.target_kind)&&!id(i.target_id)||i.target_kind==='source'&&i.action!=='delete'||i.target_kind==='category'&&!cats.has(i.target_id)||i.action==='delete'&&i.target_kind==='personalization')return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');if(await validateControl(tx,auth,i)!==true)return out('denied');
   const selected=(await tx.query(`SELECT p.memory_id,p.memory_key,p.current_version::text FROM ${m} p WHERE p.account_id=$1 AND ($2='personalization' OR ($2='memory' AND p.memory_id::text=$3) OR ($2='category' AND p.category=$3) OR ($2='source' AND EXISTS(SELECT 1 FROM ${src} r WHERE r.account_id=p.account_id AND r.memory_id=p.memory_id AND r.source_ref::text=$3))) FOR UPDATE`,[a,i.target_kind,i.target_id??''])).rows;
   if(['memory','source'].includes(i.target_kind)&&!selected.length)return out('not_found');
   const epoch=s.epoch+1;
   if(i.target_kind==='category')await putTomb(tx,a,'category',i.target_id,epoch,i.action);
   if(i.target_kind==='personalization')await putTomb(tx,a,'personalization','all',epoch,i.action);
   const removed=[];
   if(i.target_kind==='source')await putTomb(tx,a,'source_ref',i.target_id,epoch,'delete');
   for(const r of selected){
    if(i.target_kind==='source'){
     await tx.query(`DELETE FROM ${src} WHERE account_id=$1 AND memory_id=$2 AND source_ref=$3`,[a,r.memory_id,i.target_id]);
     const remains=(await tx.query(`SELECT 1 FROM ${src} WHERE account_id=$1 AND memory_id=$2 AND memory_version=$3 AND source_visibility='active' LIMIT 1`,[a,r.memory_id,r.current_version])).rows.length;
     if(remains)continue; // independent current source survives
    }
    removed.push(r.memory_id);await putTomb(tx,a,'memory_key',r.memory_key,epoch,i.action);
    if(i.action==='delete'){
     // Opaque original source refs are tombstones only, do not retain quote/content.
     const refs=(await tx.query(`SELECT DISTINCT source_ref FROM ${src} WHERE account_id=$1 AND memory_id=$2`,[a,r.memory_id])).rows;
     for(const ref of refs)await putTomb(tx,a,'source_ref',ref.source_ref,epoch,'delete');
     await tx.query(`DELETE FROM ${m} WHERE account_id=$1 AND memory_id=$2`,[a,r.memory_id]);
    }else{
     const next=Number(r.current_version)+1;
     await tx.query(`UPDATE ${m} SET status='suppressed',current_version=$3 WHERE account_id=$1 AND memory_id=$2`,[a,r.memory_id,next]);
     await tx.query(`INSERT INTO ${v}(account_id,memory_id,version,change_kind,permission_epoch) VALUES($1,$2,$3,'suppressed',$4)`,[a,r.memory_id,next,epoch]);
     await tx.query(`DELETE FROM ${ix} WHERE account_id=$1 AND memory_id=$2`,[a,r.memory_id]);
    }
   }
   await tx.query(`UPDATE ${jobs} SET state='stale' WHERE account_id=$1 AND state IN ('queued','running')`,[a]);
   return out(i.action==='delete'?'deleted':'suppressed',{affected:removed,preserved_history:true,...await bump(tx,a,s,{epoch:true,enabled:i.target_kind==='personalization'?false:s.enabled})});
  });
 },
 async readback(proof){
  return run(proof,async(tx,a,s)=>{
   const rows=(await tx.query(`SELECT memory_id,category,current_version::text,status FROM ${m} WHERE account_id=$1 ORDER BY memory_id LIMIT 50`,[a])).rows;
   return out('ready',{items:rows,revision:s.revision,permission_epoch:s.epoch,personalization_enabled:s.enabled});
  },{readOnly:true});
 }
 });
}
