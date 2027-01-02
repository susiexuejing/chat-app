// DEV-only candidate gate using existing source's session/fixture join.
// Scope and epoch are independent of legacy path capture_enabled.
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function createCognitionIdentityGate({enabled=false,environment,resolveRegistry,readPermission,allowReconciliation=()=>false}={}){
 if(enabled!==true||environment!=='DEV')return async()=>null;
 if(![resolveRegistry,readPermission,allowReconciliation].every(x=>typeof x==='function'))throw Error('missing trusted authorization dependencies');
 return async (tx,proof,conversation)=>{
  if(typeof tx?.query!=='function'||!digest.test(proof?.browserDigest??'')||!digest.test(proof?.sessionDigest??'')||!uuid.test(conversation))return null;
  const rows=(await tx.query(`SELECT s.account_id AS id FROM ef_quiz_account_dev.session s
      JOIN ef_quiz_account_dev.chat_path_fixture_account f USING(account_id)
      WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()

      `,[proof.browserDigest,proof.sessionDigest])).rows;
  if(rows.length!==1||!uuid.test(rows[0].id))return null;
  const account=rows[0].id;
  const scope=await resolveRegistry({owner:account,session:proof.sessionDigest},conversation);
  if(!scope||scope.owner!==account||scope.session!==proof.sessionDigest||scope.thread!==conversation)return null;
  const permission=await readPermission(tx,account);
  const recheck=(await tx.query(`SELECT s.account_id AS id FROM ef_quiz_account_dev.session s JOIN ef_quiz_account_dev.chat_path_fixture_account f USING(account_id)
   WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()`,[proof.browserDigest,proof.sessionDigest])).rows;
  if(recheck.length!==1||recheck[0].id!==account)return null;
  if(!permission||permission.current_context_enabled!==true||!Number.isSafeInteger(permission.epoch)||permission.epoch<0)return null;
  return Object.freeze({account_id:account,conversation_id:conversation,permission_epoch:permission.epoch,allow_create:true,
    allow_epoch_reconcile:await allowReconciliation(tx,scope,permission)===true});
 };
}
