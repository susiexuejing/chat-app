// Runtime identity is an unexported process-local proof from the trusted worker
// startup, never an HTTP parameter, browser cookie or caller account ID.
const S='ef_quiz_account_dev';
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const purposeAllowed=p=>['memory_extract','mode_path_analysis'].includes(p);
const deny=async()=>null;
export function makeDerivedWorkerAuthority({enabled=false,environment,serviceProof,configuredAccount,configuredExperiment,configuredSourceEpoch}={}){
 if(enabled!==true||environment!=='DEV')return Object.freeze({authorizeWorker:deny,authorizeQueue:deny,authorizeSweep:deny,authorizeWriter:deny});
 if(!serviceProof||typeof serviceProof!=='object'||!id(configuredAccount)||typeof configuredExperiment!=='string'||!configuredExperiment||configuredExperiment.length>120||!Number.isSafeInteger(configuredSourceEpoch)||configuredSourceEpoch<0)throw TypeError('trusted process identity and exact approved fixture required');
 async function resolve(tx,proof,purpose){
  if(proof!==serviceProof||purpose!==undefined&&!purposeAllowed(purpose))return null;
  try{const {rows}=await tx.query('SELECT purposes,source_permission_epoch::text FROM '+S+'.derived_worker_permit WHERE account_id=$1 AND experiment_id=$2 AND source_permission_epoch=$3 AND enabled=true AND expires_at>clock_timestamp()',[configuredAccount,configuredExperiment,configuredSourceEpoch]);const r=rows[0];if(rows.length!==1||!Array.isArray(r.purposes)||!r.purposes.length||r.purposes.some(p=>!purposeAllowed(p))||purpose!==undefined&&!r.purposes.includes(purpose))return null;
   return {account_id:configuredAccount,permission_epoch:configuredSourceEpoch,source_permission_epoch:configuredSourceEpoch,purposes:r.purposes,experiment_id:configuredExperiment};
  }catch{return null;}
 }
 return Object.freeze({
  authorizeWorker:resolve,
  authorizeSweep:(tx,proof)=>resolve(tx,proof),
  async authorizeQueue(tx,proof,conversation){
   if(!id(conversation))return null;const a=await resolve(tx,proof);if(!a)return null;
   try{const {rows}=await tx.query('SELECT 1 FROM '+S+'.derived_authorized_fictional_source WHERE account_id=$1 AND conversation_id=$2 AND permission_epoch=$3 AND purpose=ANY($4::text[]) AND experiment_id=$5 LIMIT 1',[a.account_id,conversation,a.source_permission_epoch,a.purposes,a.experiment_id]);return rows.length===1?{...a,conversation_id:conversation}:null;}catch{return null;}
  },
  async authorizeWriter(tx,proof,material){const a=await resolve(tx,proof,material?.purpose);return a?.account_id===material?.account_id?a:null;},
 });
}
