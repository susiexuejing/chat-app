// EF427 isolated database candidate. No scheduled task, real model, front-end or deployment.
// Caller-supplied proposal may only be admitted by independently trusted validators.
import {createHash} from 'node:crypto';
const S='ef_quiz_account_dev',st=S+'.pattern_analysis_state',job=S+'.pattern_analysis_job',inc=S+'.pattern_incident',disc=S+'.pattern_discussion',pat=S+'.personal_pattern',evid=S+'.pattern_evidence',thr=S+'.pattern_theory_reference',wd=S+'.pattern_withdrawal';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),rev=x=>Number.isSafeInteger(x)&&x>=0;
const text=(x,n)=>typeof x==='string'&&x.trim()&&[...x].length<=n;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
const ary=(x,n,check)=>Array.isArray(x)&&x.length<=n&&new Set(x).size===x.length&&x.every(check);
const out=(status,fields={})=>({status,...fields});
export function createPatternPathStore({transaction,authorize,validateConsent,validateJob,validateIncident,validatePattern,checkTheory,checkSources,validateControl,validateCompletion,orderByVerifiedDiscussionPosition=false}={}){
 if(![transaction,authorize,validateConsent,validateJob,validateIncident,validatePattern,checkTheory,checkSources,validateControl,validateCompletion].every(f=>typeof f==='function'))throw TypeError('missing trusted dependency');
 async function run(proof,fn,{create=false,readOnly=false}={}){
  return transaction(async tx=>{
   const a=await authorize(tx,proof);if(!a||!id(a.account_id))return out('denied');
   const owner=a.account_id;
   await tx.query(`SELECT pg_advisory_xact_lock${readOnly?'_shared':''}(hashtextextended($1,427))`,[owner]);
   if(create)await tx.query(`INSERT INTO ${st}(account_id) VALUES($1) ON CONFLICT DO NOTHING`,[owner]);
   const row=(await tx.query(`SELECT revision::text,permission_epoch::text,analysis_enabled,watermark::text FROM ${st} WHERE account_id=$1 ${readOnly?'':'FOR UPDATE'}`,[owner])).rows[0];
   if(!row)return out('denied');
   const s={revision:Number(row.revision),epoch:Number(row.permission_epoch),enabled:row.analysis_enabled,watermark:Number(row.watermark)};
   if(![s.revision,s.epoch,s.watermark].every(rev))return out('invalid_state');
   return fn(tx,owner,s,a);
  });
 }
 const current=(s,i)=>s.enabled&&s.revision===i.expected_revision&&s.epoch===i.permission_epoch;
 async function bump(tx,a,s,{epoch=false,enabled=s.enabled,watermark=s.watermark,jobId=null}={}){
  const next={revision:s.revision+1,permission_epoch:s.epoch+(epoch?1:0),watermark};
  if(epoch||enabled!==s.enabled)await tx.query(`UPDATE ${st} SET revision=$2,permission_epoch=$3,analysis_enabled=$4,watermark=$5 WHERE account_id=$1`,[a,next.revision,next.permission_epoch,enabled,watermark]);
  else await tx.query(`UPDATE ${st} SET revision=$2,watermark=$3 WHERE account_id=$1`,[a,next.revision,watermark]);
  if(jobId)await tx.query(`UPDATE ${job} SET base_revision=$3,status='running' WHERE account_id=$1 AND job_id=$2 AND status IN ('queued','running')`,[a,jobId,next.revision]);
  return next;
 }
 const activeJob=async(tx,a,s,jid)=>
  !jid?null:(await tx.query(`SELECT job_id,source_turn_ids,status,base_revision::text,permission_epoch::text,from_watermark::text,to_watermark::text FROM ${job} WHERE account_id=$1 AND job_id=$2 AND status IN ('queued','running') AND base_revision=$3 AND permission_epoch=$4 FOR UPDATE`,[a,jid,s.revision,s.epoch])).rows[0];
 const blocked=async(tx,a,c)=>(await tx.query(`SELECT 1 FROM ${wd} WHERE account_id=$1 AND ((target_kind='incident_key' AND target_ref=$2) OR (target_kind='source_ref' AND target_ref=$3) OR target_kind='analysis') LIMIT 1`,[a,c.incident_key,c.source.source_ref])).rows.length>0;
 // Revalidate independently persisted evidence and actually supplied sources
 // before exposing a candidate to the user. Similarity alone never authorizes.
 async function visibleEvidence(tx,a,patternId,auth){
  const rows=(await tx.query(`SELECT e.incident_id,e.evidence_role,e.incident_revision::text,i.revision::text,i.status FROM ${evid} e JOIN ${inc} i ON i.account_id=e.account_id AND i.incident_id=e.incident_id WHERE e.account_id=$1 AND e.pattern_id=$2`,[a,patternId])).rows;
  if(rows.filter(r=>r.evidence_role==='support').length<2||rows.some(r=>r.status!=='active'||r.revision!==r.incident_revision))return false;
  for(const r of rows){
   const refs=(await tx.query(`SELECT source_ref,source_version,quote_hash FROM ${disc} WHERE account_id=$1 AND incident_id=$2 AND status='active'`,[a,r.incident_id])).rows;
   if(!refs.length||await checkSources(tx,auth,refs,r.incident_id)!==true)return false;
  }
  const theories=(await tx.query(`SELECT theory_id,theory_version AS version,source_ref,rationale FROM ${thr} WHERE account_id=$1 AND pattern_id=$2`,[a,patternId])).rows;
  for(const t of theories)if(await checkTheory(tx,t)!==true)return false;
  return true;
 }
 const addWithdrawal=async(tx,a,kind,ref,e)=>tx.query(`INSERT INTO ${wd}(account_id,target_kind,target_ref,permission_epoch) VALUES($1,$2,$3,$4) ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET permission_epoch=excluded.permission_epoch`,[a,kind,ref,e]);
 return Object.freeze({
 async enable(proof,consent){
  return run(proof,async(tx,a,s,auth)=>{
   if(await validateConsent(tx,auth,consent)!==true)return out('denied');
   if((await tx.query(`SELECT 1 FROM ${wd} WHERE account_id=$1 AND target_kind='analysis' LIMIT 1`,[a])).rows.length)return out('regrant_requires_review');
   return out('enabled',await bump(tx,a,s,{enabled:true}));
  },{create:true});
 },
 async enqueue(proof,i){
  if(!i||!id(i.job_id)||!hash(i.dedup_key)||!ary(i.source_turn_ids,50,id)||!rev(i.to_watermark)||!rev(i.from_watermark))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   if(i.from_watermark!==s.watermark||i.to_watermark<s.watermark)return out('conflict');
   if(!i.source_turn_ids.length)return out('skipped');
   if(await validateJob(tx,auth,i)!==true)return out('denied');
   const prior=(await tx.query(`SELECT job_id,status FROM ${job} WHERE account_id=$1 AND dedup_key=$2`,[a,i.dedup_key])).rows[0];
   if(prior)return out('duplicate',{job_id:prior.job_id,job_status:prior.status});
   await tx.query(`INSERT INTO ${job}(account_id,job_id,dedup_key,base_revision,permission_epoch,from_watermark,to_watermark,source_turn_ids,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued')`,[a,i.job_id,i.dedup_key,s.revision,s.epoch,i.from_watermark,i.to_watermark,i.source_turn_ids]);
   return out('queued',{job_id:i.job_id});
  });
 },
 async upsertIncident(proof,i,proposal){
  if(!i||!id(i.job_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');const j=await activeJob(tx,a,s,i.job_id);if(!j)return out('stale');
   const c=await validateIncident(tx,auth,proposal);
   if(!c||!id(c.incident_id)||!hash(c.incident_key)||!id(c.discussion_id)||!text(c.description,600)||!['day','month','year','approx','unknown'].includes(c.temporal_precision)||c.event_date!=null&&!date(c.event_date)||c.temporal_precision==='unknown'&&c.event_date!=null||!['independent','same_event','uncertain'].includes(c.identity_assessment))return out('invalid_evidence');
   const p=c.source;
   if(!p||p.account_id!==a||p.role!=='user'||![p.source_ref,p.conversation_id,p.turn_id,p.message_id].every(id)||!j.source_turn_ids.includes(p.turn_id)||!text(p.source_version,100)||!text(p.quote,1200)||!p.quote.includes(c.description)||!text(c.excerpt,600)||!p.quote.includes(c.excerpt)||!hash(p.quote_hash)||createHash('sha256').update(p.quote,'utf8').digest('hex')!==p.quote_hash||!date(p.discussion_date)||await blocked(tx,a,c))return out('invalid_evidence');
   const existing=(await tx.query(`SELECT incident_id,status,revision::text,description FROM ${inc} WHERE account_id=$1 AND incident_key=$2 FOR UPDATE`,[a,c.incident_key])).rows[0];
   // The identity assessor may explicitly recognize same event; a same-event
   // classification with no existing stable key must be reviewed, never fabricated.
   if(c.identity_assessment==='same_event'&&!existing)return out('needs_review');
   if(existing&&existing.status==='withdrawn')return out('denied');
   const prev=(await tx.query(`SELECT incident_id,discussion_id FROM ${disc} WHERE account_id=$1 AND source_ref=$2`,[a,p.source_ref])).rows[0];
   if(prev)return out(prev.incident_id===(existing?.incident_id??c.incident_id)?'already_recorded':'conflict',{incident_id:prev.incident_id});
   if(existing&&c.identity_assessment!=='same_event')return out('needs_review');
   const incidentId=existing?.incident_id??c.incident_id;
   if(!existing)await tx.query(`INSERT INTO ${inc}(account_id,incident_id,incident_key,event_date,temporal_precision,description,status,revision) VALUES($1,$2,$3,$4,$5,$6,$7,1)`,[a,incidentId,c.incident_key,c.event_date??null,c.temporal_precision,c.description,c.identity_assessment==='uncertain'?'needs_review':'active']);
   await tx.query(`INSERT INTO ${disc}(account_id,discussion_id,incident_id,source_ref,conversation_id,turn_id,message_id,source_version,quote_hash,discussion_date,excerpt,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active')`,[a,c.discussion_id,incidentId,p.source_ref,p.conversation_id,p.turn_id,p.message_id,p.source_version,p.quote_hash,p.discussion_date,c.excerpt]);
   return out(c.identity_assessment==='uncertain'?'needs_review':existing?'discussion_added':'incident_created',{incident_id:incidentId,discussion_id:c.discussion_id,...await bump(tx,a,s,{jobId:i.job_id})});
  });
 },
 async commitPattern(proof,i,proposal){
  if(!i||!id(i.job_id)||!id(i.pattern_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');if(!await activeJob(tx,a,s,i.job_id))return out('stale');
   // The semantic validator must independently verify actual experiences and actual
   // theory support. Structural source and independent-event gates still apply.
   const c=await validatePattern(tx,auth,proposal);
   if(!c)return out('invalid_evidence');if(c.kind==='none')return out('no_pattern');
   if(!text(c.name,80)||!text(c.description,800)||!text(c.uncertainty,500)||!ary(c.support,20,id)||!ary(c.counter,20,id)||c.support.some(x=>c.counter.includes(x))||!Array.isArray(c.theories)||c.theories.length>8)return out('invalid_evidence');
   if(c.support.length<2)return out('insufficient_independent_evidence');
   const selected=[...c.support,...c.counter];
   const rows=(await tx.query(`SELECT incident_id,revision::text,status FROM ${inc} WHERE account_id=$1 AND incident_id=ANY($2::uuid[])`,[a,selected])).rows;
   if(rows.length!==selected.length||rows.some(r=>r.status!=='active'))return out('invalid_evidence');
   for(const r of rows){
    const refs=(await tx.query(`SELECT source_ref,source_version,quote_hash FROM ${disc} WHERE account_id=$1 AND incident_id=$2 AND status='active'`,[a,r.incident_id])).rows;
    if(!refs.length||await checkSources(tx,auth,refs,r.incident_id)!==true)return out('invalid_evidence');
   }
   // Actual retrieved material must validate ID, version and claim support.
   for(const t of c.theories){
    if(!t||!text(t.theory_id,64)||!text(t.version,64)||!text(t.source_ref,300)||!text(t.rationale,600)||await checkTheory(tx,t)!==true)return out('invalid_theory');
   }
   const prior=(await tx.query(`SELECT revision::text,user_named,user_state FROM ${pat} WHERE account_id=$1 AND pattern_id=$2 FOR UPDATE`,[a,i.pattern_id])).rows[0];
   if(prior&&(['withdrawn','rejected'].includes(prior.user_state)||i.base_pattern_revision!==Number(prior.revision)))return out('conflict');
   const next=prior?Number(prior.revision)+1:1;
   if(prior){
    await tx.query(`UPDATE ${pat} SET name=CASE WHEN user_named THEN name ELSE $3 END,description=$4,uncertainty=$5,revision=$6,evidence_state='preliminary',activity_state='active',visibility='visible' WHERE account_id=$1 AND pattern_id=$2`,[a,i.pattern_id,c.name,c.description,c.uncertainty,next]);
    await tx.query(`DELETE FROM ${evid} WHERE account_id=$1 AND pattern_id=$2`,[a,i.pattern_id]);await tx.query(`DELETE FROM ${thr} WHERE account_id=$1 AND pattern_id=$2`,[a,i.pattern_id]);
   }else await tx.query(`INSERT INTO ${pat}(account_id,pattern_id,name,description,uncertainty,evidence_state,activity_state,user_state,visibility,revision) VALUES($1,$2,$3,$4,$5,'preliminary','active','unseen','visible',1)`,[a,i.pattern_id,c.name,c.description,c.uncertainty]);
   for(const r of rows)await tx.query(`INSERT INTO ${evid}(account_id,pattern_id,incident_id,evidence_role,incident_revision) VALUES($1,$2,$3,$4,$5)`,[a,i.pattern_id,r.incident_id,c.support.includes(r.incident_id)?'support':'counter',Number(r.revision)]);
   for(const t of c.theories)await tx.query(`INSERT INTO ${thr}(account_id,pattern_id,theory_id,theory_version,source_ref,rationale) VALUES($1,$2,$3,$4,$5,$6)`,[a,i.pattern_id,t.theory_id,t.version,t.source_ref,t.rationale]);
   return out('stored',{pattern_id:i.pattern_id,pattern_revision:next,independent_support:c.support.length,...await bump(tx,a,s,{jobId:i.job_id})});
  });
 },
 async list(proof){
  return run(proof,async(tx,a,s,auth)=>{
   const items=(await tx.query(`SELECT p.pattern_id,p.name,p.description,p.uncertainty,p.evidence_state,p.activity_state,p.user_state,p.revision::text, (SELECT count(*)::int FROM ${evid} e JOIN ${inc} x ON x.account_id=e.account_id AND x.incident_id=e.incident_id AND x.revision=e.incident_revision AND x.status='active' WHERE e.account_id=p.account_id AND e.pattern_id=p.pattern_id AND e.evidence_role='support') independent_count, (SELECT count(*)::int FROM ${evid} e JOIN ${inc} x ON x.account_id=e.account_id AND x.incident_id=e.incident_id AND x.revision=e.incident_revision AND x.status='active' JOIN ${disc} d ON d.account_id=x.account_id AND d.incident_id=x.incident_id AND d.status='active' WHERE e.account_id=p.account_id AND e.pattern_id=p.pattern_id) discussion_count FROM ${pat} p WHERE account_id=$1 AND visibility='visible' ORDER BY pattern_id LIMIT 50`,[a])).rows;
   const verified=[];if(s.enabled)for(const p of items)if(await visibleEvidence(tx,a,p.pattern_id,auth))verified.push(p);
   return out('ready',{items:verified,revision:s.revision,permission_epoch:s.epoch});
  },{readOnly:true});
 },
 async path(proof,patternId){
  if(!id(patternId))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!s.enabled)return out('denied');
   const owned=(await tx.query(`SELECT name,revision::text FROM ${pat} WHERE account_id=$1 AND pattern_id=$2 AND visibility='visible'`,[a,patternId])).rows[0];if(!owned||!await visibleEvidence(tx,a,patternId,auth))return out('not_found');
   // In the DEV UI, the already-authorized source view owns the original global
   // chat position; random discussion UUIDs cannot establish same-day chronology.
   const ordered=orderByVerifiedDiscussionPosition===true;
   if(ordered&&(!text(auth.experiment_id,120)||!rev(auth.permission_epoch)))return out('denied');
   const sourceOrder=ordered?` JOIN ${S}.derived_authorized_fictional_source q ON q.account_id=d.account_id AND q.conversation_id=d.conversation_id AND q.turn_id=d.turn_id AND q.user_message_id=d.message_id AND q.purpose='mode_path_analysis' AND q.experiment_id=$3 AND q.permission_epoch=$4`:'';
   const rows=(await tx.query(`SELECT d.discussion_id,d.incident_id,d.discussion_date::text,i.event_date::text,d.excerpt,e.evidence_role,d.source_ref,d.source_version,d.quote_hash FROM ${evid} e JOIN ${inc} i ON i.account_id=e.account_id AND i.incident_id=e.incident_id AND i.revision=e.incident_revision AND i.status='active' JOIN ${disc} d ON d.account_id=i.account_id AND d.incident_id=i.incident_id AND d.status='active'${sourceOrder} WHERE e.account_id=$1 AND e.pattern_id=$2 ORDER BY d.discussion_date,${ordered?'q.position,':''}d.discussion_id LIMIT 100`,ordered?[a,patternId,auth.experiment_id,auth.permission_epoch]:[a,patternId])).rows;
   const items=[];
   for(const r of rows)if(await checkSources(tx,auth,[{source_ref:r.source_ref,source_version:r.source_version,quote_hash:r.quote_hash}],r.incident_id)===true)items.push({path_id:r.discussion_id,incident_id:r.incident_id,discussion_date:r.discussion_date,event_date:r.event_date,excerpt:r.excerpt,evidence_role:r.evidence_role,entry_type:'EXPERIENCE_DISCUSSION'});
   return out('ready',{pattern_id:patternId,name:owned.name,pattern_revision:Number(owned.revision),revision:s.revision,permission_epoch:s.epoch,items,...(rows.length===100?{partial:true}:{})});
  },{readOnly:true});
 },
 async edit(proof,i){
  if(!i||!id(i.pattern_id)||!['rename','accept','reject','withdraw'].includes(i.action)||i.action==='rename'&&!text(i.name,80))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');const p=(await tx.query(`SELECT revision::text,user_state FROM ${pat} WHERE account_id=$1 AND pattern_id=$2 FOR UPDATE`,[a,i.pattern_id])).rows[0];
   if(!p)return out('not_found');if(Number(p.revision)!==i.base_pattern_revision||await validateControl(tx,auth,i)!==true)return out('conflict');
   if(i.action==='rename')await tx.query(`UPDATE ${pat} SET name=$3,user_named=true,revision=revision+1 WHERE account_id=$1 AND pattern_id=$2`,[a,i.pattern_id,i.name]);
   else await tx.query(`UPDATE ${pat} SET user_state=$3,visibility=CASE WHEN $3 IN ('rejected','withdrawn') THEN 'hidden' ELSE visibility END,revision=revision+1 WHERE account_id=$1 AND pattern_id=$2`,[a,i.pattern_id,({accept:'accepted',reject:'rejected',withdraw:'withdrawn'})[i.action]]);
   // UI edits cannot change analysis permission, epoch or watermark.
   await tx.query(`UPDATE ${st} SET revision=$2 WHERE account_id=$1`,[a,s.revision+1]);
   return out('updated',{pattern_revision:Number(p.revision)+1,revision:s.revision+1,permission_epoch:s.epoch,watermark:s.watermark});
  });
 },
 async withdrawSource(proof,i){
  if(!i||!id(i.source_ref))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i)||await validateControl(tx,auth,i)!==true)return out('denied');
   const d=(await tx.query(`SELECT incident_id FROM ${disc} WHERE account_id=$1 AND source_ref=$2 AND status='active' FOR UPDATE`,[a,i.source_ref])).rows[0];if(!d)return out('not_found');
   const x=(await tx.query(`SELECT incident_key FROM ${inc} WHERE account_id=$1 AND incident_id=$2 FOR UPDATE`,[a,d.incident_id])).rows[0];
   await addWithdrawal(tx,a,'source_ref',i.source_ref,s.epoch+1);
   await tx.query(`DELETE FROM ${disc} WHERE account_id=$1 AND source_ref=$2`,[a,i.source_ref]);
   const remaining=(await tx.query(`SELECT 1 FROM ${disc} WHERE account_id=$1 AND incident_id=$2 AND status='active' LIMIT 1`,[a,d.incident_id])).rows.length;
   if(!remaining)await addWithdrawal(tx,a,'incident_key',x.incident_key,s.epoch+1);
   await tx.query(`UPDATE ${inc} SET status=$3,description='需要重新核验',revision=revision+1 WHERE account_id=$1 AND incident_id=$2`,[a,d.incident_id,remaining?'needs_review':'withdrawn']);
   await tx.query(`UPDATE ${pat} SET visibility='hidden',evidence_state='needs_review',activity_state='needs_review',name=CASE WHEN user_named THEN name ELSE '待重新核验' END,description='需要重新核验',uncertainty='来源已变更',revision=revision+1 WHERE account_id=$1 AND pattern_id IN (SELECT pattern_id FROM ${evid} WHERE account_id=$1 AND incident_id=$2)`,[a,d.incident_id]);
   await tx.query(`DELETE FROM ${thr} WHERE account_id=$1 AND pattern_id IN (SELECT pattern_id FROM ${evid} WHERE account_id=$1 AND incident_id=$2)`,[a,d.incident_id]);
   await tx.query(`UPDATE ${job} SET status='stale' WHERE account_id=$1 AND status IN ('queued','running')`,[a]);
   return out('withdrawn',{incident_id:d.incident_id,preserved_history:true,...await bump(tx,a,s,{epoch:true})});
  });
 },
 async stopAnalysis(proof,i){
  if(!i)return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i)||await validateControl(tx,auth,i)!==true)return out('denied');
   await addWithdrawal(tx,a,'analysis','all',s.epoch+1);
   await tx.query(`UPDATE ${job} SET status='stale' WHERE account_id=$1 AND status IN ('queued','running')`,[a]);
   return out('stopped',{preserved_history:true,...await bump(tx,a,s,{epoch:true,enabled:false})});
  });
 },
 async retryJob(proof,i){
  if(!i||!id(i.job_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');
   const j=(await tx.query(`SELECT job_id,from_watermark::text,to_watermark::text,source_turn_ids,permission_epoch::text,status FROM ${job} WHERE account_id=$1 AND job_id=$2 FOR UPDATE`,[a,i.job_id])).rows[0];
   if(!j||j.status!=='failed'||Number(j.from_watermark)!==s.watermark||Number(j.permission_epoch)!==s.epoch)return out('stale');
   if(await validateJob(tx,auth,{...j,from_watermark:Number(j.from_watermark),to_watermark:Number(j.to_watermark)})!==true)return out('denied');
   await tx.query(`UPDATE ${job} SET status='queued',base_revision=$3 WHERE account_id=$1 AND job_id=$2`,[a,i.job_id,s.revision]);
   return out('queued',{job_id:i.job_id});
  });
 },
 async completeJob(proof,i,receipt){
  if(!i||!id(i.job_id))return out('invalid');
  return run(proof,async(tx,a,s,auth)=>{
   if(!current(s,i))return out('stale');const j=await activeJob(tx,a,s,i.job_id);if(!j)return out('stale');
   if(Number(j.from_watermark)!==s.watermark)return out('conflict');
   if(await validateCompletion(tx,auth,j,receipt)!==true){
    await tx.query(`UPDATE ${job} SET status='failed' WHERE account_id=$1 AND job_id=$2`,[a,i.job_id]);
    return out('failed',{watermark:s.watermark});
   }
   await tx.query(`UPDATE ${job} SET status='succeeded' WHERE account_id=$1 AND job_id=$2`,[a,i.job_id]);
   return out('succeeded',await bump(tx,a,s,{watermark:Number(j.to_watermark)}));
  });
 }
 });
}
