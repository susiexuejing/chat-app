// No prefix-based authorization. Only operator-enrolled exact shown source
// metadata and SHA256 verified by the DB view, under the current DEV epoch.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const purposes=new Set(['memory_extract','personalize_chat','mode_path_analysis']);
export function createDerivedFictionalScope({enabled=false,environment}={}){
 if(enabled!==true||environment!=='DEV')return async()=>false;
 return async function authorize(tx,auth,purpose,source){
  const a=auth?.account_id,c=source?.conversation_id,t=source?.turn_id,m=source?.user_message_id??source?.message_id,e=auth?.permission_epoch;
  if(![a,c,t,m].every(id)||!Number.isSafeInteger(e)||e<0||!purposes.has(purpose)||typeof auth.experiment_id!=='string'||!auth.experiment_id)return false;
  if(source.account_id!==undefined&&source.account_id!==a)return false;
  try{
   // Match the independently authorized operator writer and derived stores.
   await tx.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,$2))',[a,purpose==='mode_path_analysis'?427:426]);
   const {rows}=await tx.query('SELECT 1 FROM '+S+'.derived_authorized_fictional_source WHERE account_id=$1 AND conversation_id=$2 AND turn_id=$3 AND user_message_id=$4 AND purpose=$5 AND permission_epoch=$6 AND experiment_id=$7',[a,c,t,m,purpose,e,auth.experiment_id]);
   return rows.length===1;
  }catch{return false;}
 };
}
