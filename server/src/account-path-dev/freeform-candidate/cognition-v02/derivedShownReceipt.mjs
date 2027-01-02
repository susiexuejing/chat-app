// This adapter is invoked only after the existing verified browser "shown"
// acknowledgement, and independently revalidates the committed history.
// It creates no memory grant, analysis permission, or paid request.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const table=S+'.cognition_shown_receipt';
export function createDerivedShownReceipt({enabled=false,environment,transaction,authorize,verifyShown}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({record:async()=>({status:'disabled'})});
 if(![transaction,authorize,verifyShown].every(f=>typeof f==='function'))throw TypeError('trusted shown dependencies required');
 return Object.freeze({async record(proof,conversation,logicalRequest){
  if(!id(conversation)||!id(logicalRequest))return {status:'invalid'};
  try{
   // Check the existing in-memory acknowledgement before opening a transaction;
   // the registry resolver can itself use the database. Then reauthorize inside.
   if(await verifyShown(proof,conversation,logicalRequest)!==true)return {status:'denied'};
   return await transaction(async tx=>{
   const auth=await authorize(tx,proof,conversation);
   if(!auth||!id(auth.account_id)||auth.conversation_id!==conversation||!rev(auth.permission_epoch))return {status:'denied'};
   const {rows}=await tx.query(`SELECT t.turn_id FROM ${S}.chat_logical_turn t
     JOIN ${S}.chat_turn_attempt a ON a.account_id=t.account_id AND a.conversation_id=t.conversation_id AND a.turn_id=t.turn_id AND a.attempt_id=t.committed_attempt_id
     JOIN ${S}.chat_history_turn h ON h.account_id=t.account_id AND h.conversation_id=t.conversation_id AND h.request_id=t.request_id AND h.user_text=t.user_text AND h.assistant_text=t.assistant_text
     WHERE t.account_id=$1 AND t.conversation_id=$2 AND t.request_id=$3 AND t.status='committed'
       AND a.status='committed' AND a.permission_epoch=$4 FOR SHARE OF t`,[auth.account_id,conversation,logicalRequest,auth.permission_epoch]);
   if(rows.length!==1||!id(rows[0].turn_id))return {status:'not-current'};
   const key=[auth.account_id,conversation,rows[0].turn_id,auth.permission_epoch];
   const r=await tx.query(`INSERT INTO ${table}(account_id,conversation_id,turn_id,permission_epoch)
      VALUES($1,$2,$3,$4) ON CONFLICT(account_id,conversation_id,turn_id) DO NOTHING RETURNING turn_id`,key);
   if(r.rows.length===1)return {status:'recorded',turn_id:key[2],conversation_id:conversation};
   const prev=await tx.query(`SELECT 1 FROM ${table} WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND permission_epoch=$4`,key);
   return prev.rows.length===1?{status:'already-recorded',turn_id:key[2],conversation_id:conversation}:{status:'stale'};
  });}catch{return {status:'failed'};}
 }});
}
