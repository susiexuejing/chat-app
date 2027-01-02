// EF426/427 durable cleanup candidate. Only consumes requests already committed
// by the independently authorized source-withdrawal boundary. No browser route,
// model call, real user data export or authority to create/revoke a source.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const table=n=>S+'.'+n;
const state=table('cognition_source_cleanup');
const src=table('cognition_source');
const memoryState=table('memory_account_state'),memory=table('personal_memory'),ms=table('memory_source'),index=table('memory_index'),mv=table('memory_version'),mj=table('memory_job'),mt=table('memory_tombstone');
const patternState=table('pattern_analysis_state'),incident=table('pattern_incident'),discussion=table('pattern_discussion'),pattern=table('personal_pattern'),evidence=table('pattern_evidence'),theory=table('pattern_theory_reference'),pj=table('pattern_analysis_job'),pt=table('pattern_withdrawal');
const out=(status,data={})=>({status,...data});
export function createSourceCleanupWorker({transaction,authorizeWorker}={}){
 if(typeof transaction!=='function'||typeof authorizeWorker!=='function')throw TypeError('trusted worker dependencies required');
 async function memoryCleanup(tx,a,j){
  const s=(await tx.query(`SELECT permission_epoch::text FROM ${memoryState} WHERE account_id=$1 FOR UPDATE`,[a])).rows[0];
  if(!s)return 0;
  const epoch=Number(s.permission_epoch)+1;
  if(!Number.isSafeInteger(epoch))throw Error('invalid epoch');
  const rows=(await tx.query(`SELECT p.memory_id,p.memory_key,p.current_version::text,p.status FROM ${memory} p WHERE p.account_id=$1
      AND EXISTS (SELECT 1 FROM ${ms} r WHERE r.account_id=p.account_id AND r.memory_id=p.memory_id AND r.source_ref=$2) FOR UPDATE`,[a,j.source_ref])).rows;
  if(!rows.length)return 0;
  await tx.query(`INSERT INTO ${mt}(account_id,target_kind,target_ref,revoke_epoch,reason) VALUES($1,'source_ref',$2,$3,$4)
        ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET revoke_epoch=excluded.revoke_epoch,reason=excluded.reason`,[a,j.source_ref,epoch,j.action==='delete_derived'?'delete':'suppress']);
  let affected=0;
  for(const p of rows){
   if(j.action==='delete_derived')await tx.query(`DELETE FROM ${ms} WHERE account_id=$1 AND memory_id=$2 AND source_ref=$3`,[a,p.memory_id,j.source_ref]);
   else await tx.query(`UPDATE ${ms} SET source_visibility='withdrawn' WHERE account_id=$1 AND memory_id=$2 AND source_ref=$3`,[a,p.memory_id,j.source_ref]);
   // Only an independent active reference of the CURRENT version preserves
   // the item. A stale or already withdrawn reference cannot resurrect it.
   const remaining=(await tx.query(`SELECT 1 FROM ${ms} r JOIN ${src} s ON s.account_id=r.account_id AND s.source_ref=r.source_ref AND s.status='active'
      WHERE r.account_id=$1 AND r.memory_id=$2 AND r.memory_version=$3 AND r.source_visibility='active' LIMIT 1`,[a,p.memory_id,p.current_version])).rows.length;
   if(remaining)continue;
   affected++;
   await tx.query(`INSERT INTO ${mt}(account_id,target_kind,target_ref,revoke_epoch,reason) VALUES($1,'memory_key',$2,$3,$4)
       ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET revoke_epoch=excluded.revoke_epoch,reason=excluded.reason`,[a,p.memory_key,epoch,j.action==='delete_derived'?'delete':'suppress']);
   if(j.action==='delete_derived')await tx.query(`DELETE FROM ${memory} WHERE account_id=$1 AND memory_id=$2`,[a,p.memory_id]);
   else if(p.status==='active'){
    const v=Number(p.current_version)+1;
    await tx.query(`UPDATE ${memory} SET status='suppressed',current_version=$3 WHERE account_id=$1 AND memory_id=$2`,[a,p.memory_id,v]);
    await tx.query(`INSERT INTO ${mv}(account_id,memory_id,version,change_kind,permission_epoch) VALUES($1,$2,$3,'suppressed',$4)`,[a,p.memory_id,v,epoch]);
    await tx.query(`DELETE FROM ${index} WHERE account_id=$1 AND memory_id=$2`,[a,p.memory_id]);
   }
  }
  await tx.query(`UPDATE ${mj} SET state='stale' WHERE account_id=$1 AND state IN ('queued','running')`,[a]);
  await tx.query(`UPDATE ${memoryState} SET permission_epoch=$2,revision=revision+1 WHERE account_id=$1`,[a,epoch]);
  return affected;
 }
 async function patternCleanup(tx,a,j){
  const s=(await tx.query(`SELECT permission_epoch::text FROM ${patternState} WHERE account_id=$1 FOR UPDATE`,[a])).rows[0];
  if(!s)return 0;
  const epoch=Number(s.permission_epoch)+1;
  if(!Number.isSafeInteger(epoch))throw Error('invalid epoch');
  const d=(await tx.query(`SELECT d.incident_id,i.incident_key FROM ${discussion} d JOIN ${incident} i ON i.account_id=d.account_id AND i.incident_id=d.incident_id
     WHERE d.account_id=$1 AND d.source_ref=$2 FOR UPDATE OF d,i`,[a,j.source_ref])).rows[0];
  if(!d)return 0;
  await tx.query(`INSERT INTO ${pt}(account_id,target_kind,target_ref,permission_epoch) VALUES($1,'source_ref',$2,$3)
     ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET permission_epoch=excluded.permission_epoch`,[a,j.source_ref,epoch]);
  await tx.query(`DELETE FROM ${discussion} WHERE account_id=$1 AND source_ref=$2`,[a,j.source_ref]);
  const remaining=(await tx.query(`SELECT 1 FROM ${discussion} d JOIN ${src} s ON s.account_id=d.account_id AND s.source_ref=d.source_ref AND s.status='active'
    WHERE d.account_id=$1 AND d.incident_id=$2 AND d.status='active' LIMIT 1`,[a,d.incident_id])).rows.length;
  if(!remaining)await tx.query(`INSERT INTO ${pt}(account_id,target_kind,target_ref,permission_epoch) VALUES($1,'incident_key',$2,$3)
    ON CONFLICT(account_id,target_kind,target_ref) DO UPDATE SET permission_epoch=excluded.permission_epoch`,[a,d.incident_key,epoch]);
  await tx.query(`UPDATE ${incident} SET status=$3,description='需要重新核验',revision=revision+1 WHERE account_id=$1 AND incident_id=$2`,[a,d.incident_id,remaining?'needs_review':'withdrawn']);
  await tx.query(`UPDATE ${pattern} SET visibility='hidden',evidence_state='needs_review',activity_state='needs_review',name=CASE WHEN user_named THEN name ELSE '待重新核验' END,description='需要重新核验',uncertainty='来源已变更',revision=revision+1 WHERE account_id=$1 AND pattern_id IN (SELECT pattern_id FROM ${evidence} WHERE account_id=$1 AND incident_id=$2)`,[a,d.incident_id]);
  await tx.query(`DELETE FROM ${theory} WHERE account_id=$1 AND pattern_id IN (SELECT pattern_id FROM ${evidence} WHERE account_id=$1 AND incident_id=$2)`,[a,d.incident_id]);
  await tx.query(`UPDATE ${pj} SET status='stale' WHERE account_id=$1 AND status IN ('queued','running')`,[a]);
  await tx.query(`UPDATE ${patternState} SET permission_epoch=$2,revision=revision+1 WHERE account_id=$1`,[a,epoch]);
  return 1;
 }
 return async proof=>{
  try{return await transaction(async tx=>{
   const auth=await authorizeWorker(tx,proof);if(!auth||!id(auth.account_id)||auth.authorized_cleanup!==true)return out('denied');
   const a=auth.account_id;
   // Match memory and pattern stores' advisory locks before claiming work.
   // Stable acquisition order also avoids memory/pattern lock inversion.
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,426))',[a]);
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,427))',[a]);
   const j=(await tx.query(`SELECT source_ref,target,action FROM ${state} WHERE account_id=$1 AND state='pending' ORDER BY requested_at,source_ref,target,action LIMIT 1 FOR UPDATE SKIP LOCKED`,[a])).rows[0];
   if(!j)return out('empty');
   if(!id(j.source_ref)||!['memory','pattern'].includes(j.target)||!['suppress','delete_derived'].includes(j.action))return out('invalid');
   // A pending request never creates authority: its referenced source must
   // already be revoked or absent, and the request is immutable to this worker.
   if((await tx.query(`SELECT 1 FROM ${src} WHERE account_id=$1 AND source_ref=$2 AND status='active'`,[a,j.source_ref])).rows.length)return out('not_withdrawn');
   const affected=j.target==='memory'?await memoryCleanup(tx,a,j):await patternCleanup(tx,a,j);
   await tx.query(`UPDATE ${state} SET state='completed',completed_at=clock_timestamp() WHERE account_id=$1 AND source_ref=$2 AND target=$3 AND action=$4 AND state='pending'`,[a,j.source_ref,j.target,j.action]);
   return out('completed',{target:j.target,affected});
  });}catch{return out('retryable_failure');} // rollback means still pending
 };
}
