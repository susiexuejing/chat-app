// Existing verified account cookie/session + independent UI permit. Does not
// turn a paid window, fixture expiration, or analysis enrollment into consent.
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const S='ef_quiz_account_dev';
export async function verifyDerivedPatternUiScopeStorage(db){
 try{const {rows}=await db.query(`SELECT has_table_privilege(current_user,'${S}.derived_pattern_ui_scope','SELECT') AND NOT has_any_column_privilege(current_user,'${S}.derived_pattern_ui_scope','INSERT,UPDATE') AND NOT has_table_privilege(current_user,'${S}.derived_pattern_ui_scope','DELETE,TRUNCATE') AS ready`);return rows.length===1&&rows[0].ready===true;}catch{return false;}
}
export function makeDerivedPatternUiScope({enabled=false,environment}={}){
 if(enabled!==true||environment!=='DEV')return async()=>null;
 return async function resolve(tx,proof){
  if(!hex(proof?.browserDigest)||!hex(proof?.sessionDigest))return null;
  try{const {rows}=await tx.query('SELECT s.account_id,u.source_permission_epoch::text,u.experiment_id FROM '+S+'.session s JOIN '+S+'.derived_pattern_ui_scope u ON u.account_id=s.account_id WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.expires_at>clock_timestamp() AND u.enabled=true AND u.expires_at>clock_timestamp()',[proof.browserDigest,proof.sessionDigest]);const r=rows[0];const epoch=Number(r?.source_permission_epoch);return rows.length===1&&id(r.account_id)&&Number.isSafeInteger(epoch)&&epoch>=0&&typeof r.experiment_id==='string'&&r.experiment_id?{account_id:r.account_id,source_permission_epoch:epoch,experiment_id:r.experiment_id}:null;}catch{return null;}
 };
}
