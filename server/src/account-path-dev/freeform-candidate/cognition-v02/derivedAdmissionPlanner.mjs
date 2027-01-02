// Runtime-independent planner: only IDs and revision/version metadata.
// No raw conversation text, no automatic consent, no provider calls.
const S='ef_quiz_account_dev';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const safe=x=>Number.isSafeInteger(x)&&x>=0;
const receiptJoin=`FROM ${S}.cognition_shown_receipt r
 JOIN ${S}.chat_logical_turn t ON t.account_id=r.account_id AND t.conversation_id=r.conversation_id AND t.turn_id=r.turn_id
 JOIN ${S}.chat_turn_attempt a ON a.account_id=t.account_id AND a.conversation_id=t.conversation_id AND a.turn_id=t.turn_id AND a.attempt_id=t.committed_attempt_id AND a.permission_epoch=r.permission_epoch
 JOIN ${S}.chat_history_turn h ON h.account_id=t.account_id AND h.conversation_id=t.conversation_id AND h.request_id=t.request_id AND h.user_text=t.user_text AND h.assistant_text=t.assistant_text
 WHERE t.status='committed' AND a.status='committed'`;
export function createDerivedAdmissionPlanner({enabled=false,environment,transaction,authorize,authorizeSource,verifiedSourceView=false,approvedSourceView=false}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({resolveCommittedScope:async()=>null,readAuthorizedPlan:async()=>null});
 if(![transaction,authorize,authorizeSource].every(f=>typeof f==='function'))throw TypeError('trusted scope and source checks required');
 const from=verifiedSourceView===true?'FROM '+S+'.derived_verified_shown_source r WHERE true':receiptJoin;
 const projection=verifiedSourceView===true?'r.account_id,r.conversation_id,r.turn_id,r.user_message_id,r.position::text AS "position"':'r.account_id,r.conversation_id,r.turn_id,t.user_message_id,h.position::text AS "position"';
 const position=verifiedSourceView===true?'r.position':'h.position';
 async function resolve(tx,proof,trigger){
  if(!uuid(trigger?.conversation_id)||!uuid(trigger?.turn_id))return null;
  const auth=await authorize(tx,proof,trigger.conversation_id);
  if(!auth||!uuid(auth.account_id)||auth.conversation_id!==trigger.conversation_id||!safe(auth.permission_epoch))return null;
  const {rows}=await tx.query(`SELECT ${projection}
    ${from} AND r.account_id=$1 AND r.conversation_id=$2 AND r.turn_id=$3 AND r.permission_epoch=$4`,[auth.account_id,trigger.conversation_id,trigger.turn_id,auth.permission_epoch]);
  if(rows.length!==1||!safe(Number(rows[0].position)))return null;
  return {auth,row:rows[0]};
 }
 return Object.freeze({
  async resolveCommittedScope(proof,trigger){
   try{return await transaction(async tx=>{const r=await resolve(tx,proof,trigger);return r?{account_id:r.row.account_id,conversation_id:r.row.conversation_id,turn_id:r.row.turn_id,status:'committed',shown:true}:null;});}catch{return null;}
  },
  async readAuthorizedPlan(proof,scope,purpose){
   if(!['memory_extract','mode_path_analysis'].includes(purpose))return null;
   try{return await transaction(async tx=>{
    const r=await resolve(tx,proof,scope);if(!r||r.auth.account_id!==scope.account_id)return null;
    const {auth,row}=r,a=auth.account_id;
    if(purpose==='memory_extract'){
      // Only one current extraction grant is unambiguous. Its source scope,
      // sensitivity and purpose must be independently approved by the caller.
      const {rows}=await tx.query(`SELECT s.revision::text,s.permission_epoch::text,g.grant_id,g.category_scope,g.sensitivity_scope,g.source_scope,g.consent_source_ref
        FROM ${S}.memory_account_state s JOIN ${S}.memory_grant g ON g.account_id=s.account_id
        WHERE s.account_id=$1 AND g.purpose='memory_extract' AND g.status='active'
        AND g.permission_epoch=s.permission_epoch AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) LIMIT 2`,[a]);
      if(rows.length!==1)return null;const g=rows[0];
      if(!uuid(g.grant_id)||!safe(Number(g.revision))||!safe(Number(g.permission_epoch))||await authorizeSource(tx,auth,purpose,row,g)!==true)return null;
      return {account_id:a,granted:true,grant_id:g.grant_id,expected_revision:Number(g.revision),permission_epoch:Number(g.permission_epoch),source_turn_ids:[row.turn_id]};
    }
    const state=(await tx.query(`SELECT revision::text,permission_epoch::text,watermark::text FROM ${S}.pattern_analysis_state WHERE account_id=$1 AND analysis_enabled=true`,[a])).rows[0];
    if(!state||![state.revision,state.permission_epoch,state.watermark].every(x=>safe(Number(x))))return null;
    const fromWatermark=Number(state.watermark);if(Number(row.position)<=fromWatermark)return null;
    const found=approvedSourceView===true?(await tx.query(`SELECT r.account_id,r.conversation_id,r.turn_id,r.user_message_id,r.position::text AS "position"
       FROM ${S}.derived_authorized_fictional_source q JOIN ${S}.derived_verified_shown_source r USING(account_id,conversation_id,turn_id,user_message_id,permission_epoch)
       WHERE q.account_id=$1 AND r.position>$2 AND r.position<=$3 AND q.purpose='mode_path_analysis' AND q.permission_epoch=$4 AND q.experiment_id=$5 ORDER BY r.position LIMIT 51`,[a,fromWatermark,Number(row.position),auth.permission_epoch,auth.experiment_id])).rows:
     (await tx.query(`SELECT ${projection}
       ${from} AND r.account_id=$1 AND ${position}>$2 AND ${position}<=$3 ORDER BY ${position} LIMIT 51`,[a,fromWatermark,Number(row.position)])).rows;
    if(found.length>50)return null; // independent catch-up requires a new approved bounded batch
    const eligible=[];for(const item of found){
      if(!safe(Number(item.position))||await authorizeSource(tx,auth,purpose,item,state)!==true)return null;
      eligible.push(item.turn_id);
    }
    if(!eligible.includes(row.turn_id)||new Set(eligible).size!==eligible.length)return null;
    return {account_id:a,granted:true,expected_revision:Number(state.revision),permission_epoch:Number(state.permission_epoch),from_watermark:fromWatermark,to_watermark:Number(row.position),source_turn_ids:eligible};
   });}catch{return null;}
  }
 });
}
