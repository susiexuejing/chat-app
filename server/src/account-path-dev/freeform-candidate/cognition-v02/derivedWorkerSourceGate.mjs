// Model-result writer validates from the restricted original-source view.
// Never grants access to the raw chat table or accepts a model's claimed source.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
export function createDerivedWorkerSourceGate({enabled=false,environment}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({validate:async()=>null,checkBundle:async()=>false});
 async function validate(tx,auth,claim,purpose){
  if(!id(auth?.account_id)||!Number.isSafeInteger(auth.source_permission_epoch)||auth.source_permission_epoch<0||!id(claim?.source_ref)||typeof auth.experiment_id!=='string'||!auth.experiment_id||!['memory_extract','personalize_chat','mode_path_analysis'].includes(purpose))return null;
  try{const {rows}=await tx.query('SELECT account_id,conversation_id,turn_id,user_message_id AS message_id,source_ref,source_version,quote_hash,quote,created_at FROM '+S+'.derived_model_source WHERE account_id=$1 AND purpose=$2 AND permission_epoch=$3 AND source_ref=$4 AND source_version=$5 AND quote_hash=$6 AND experiment_id=$7',[auth.account_id,purpose,auth.source_permission_epoch,claim.source_ref,claim.source_version,claim.quote_hash,auth.experiment_id]);
   return rows.length===1?{...rows[0],role:'user'}:null;}catch{return null;}
 }
 return Object.freeze({validate,async checkBundle(tx,auth,refs,purpose){if(!Array.isArray(refs)||!refs.length||refs.length>30)return false;for(const r of refs)if(!await validate(tx,auth,r,purpose))return false;return true;}});
}
