// DEV default-off candidate. Binds the new mode UI to existing verified account
// cookie resolver and fixture/session admission, plus explicit analysis opt-in.
// It deliberately cannot create memory/incident/pattern or enable analysis.
import {resolveAdmittedAccount} from '../fixture-scope-ef399.mjs';
import {readCognitionEnrollment} from './cognitionEnrollment.mjs';
import {createPatternPathStore} from './patternPathStore.mjs';
import {createPatternUiBoundary} from './patternUiBoundary.mjs';
import {createSourceGate} from './sourceGate.mjs';
import {createDerivedFictionalScope} from './derivedFictionalScope.mjs';
import {makeDerivedPatternUiScope,verifyDerivedPatternUiScopeStorage} from './derivedPatternUiScope.mjs';
const S='ef_quiz_account_dev';const memory=['memory_account_state','memory_grant','personal_memory','memory_source','memory_index','memory_tombstone'];const mode=['pattern_analysis_state','personal_pattern','pattern_incident','pattern_discussion','pattern_evidence','pattern_theory_reference'];const readTables=[...memory,...mode];
const blocked=()=>({http:404,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},body:{status:'not-found'}});
const deny=async()=>false;const no=async()=>null;
const scopeSql=`SELECT analysis_enabled FROM ${S}.pattern_analysis_state WHERE account_id=$1`;
export async function verifyDerivedUiStorage(db){
 if(typeof db?.query!=='function')return false;
 try{const r=await db.query(`SELECT current_database()='ef_quiz_qa_dev' AND current_user='ef_quiz_account_qa_runtime' AND session_user=current_user AND inet_server_addr() IS NULL
  AND (SELECT count(*) FROM unnest($1::text[]) n WHERE to_regclass('${S}.'||n) IS NOT NULL)=cardinality($1::text[])
  AND (SELECT bool_and(has_table_privilege(current_user,to_regclass('${S}.'||n),'SELECT') AND NOT has_table_privilege(current_user,to_regclass('${S}.'||n),'INSERT,UPDATE,DELETE,TRUNCATE')) FROM unnest($1::text[]) n)
  AND (SELECT bool_and(NOT has_any_column_privilege(current_user,to_regclass('${S}.'||n),'UPDATE')) FROM unnest($2::text[]) n)
  AND has_table_privilege(current_user,'${S}.derived_authorized_fictional_source','SELECT')
  AND NOT has_any_column_privilege(current_user,'${S}.derived_fictional_scope','SELECT,INSERT,UPDATE')
  AND NOT has_table_privilege(current_user,'${S}.derived_fictional_scope','DELETE,TRUNCATE')
  AND has_column_privilege(current_user,'${S}.pattern_analysis_state','revision','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','account_id','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','analysis_enabled','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','permission_epoch','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.pattern_analysis_state','watermark','UPDATE')
  AND has_column_privilege(current_user,'${S}.personal_pattern','name','UPDATE')
  AND has_column_privilege(current_user,'${S}.personal_pattern','user_named','UPDATE')
  AND has_column_privilege(current_user,'${S}.personal_pattern','user_state','UPDATE')
  AND has_column_privilege(current_user,'${S}.personal_pattern','visibility','UPDATE')
  AND has_column_privilege(current_user,'${S}.personal_pattern','revision','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','description','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','account_id','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','pattern_id','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','evidence_state','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','uncertainty','UPDATE')
  AND NOT has_column_privilege(current_user,'${S}.personal_pattern','activity_state','UPDATE') AS ready`,[readTables,readTables.filter(n=>!['pattern_analysis_state','personal_pattern'].includes(n))]);return r.rows?.length===1&&r.rows[0].ready===true;}catch{return false;}
}
export async function prepareDerivedPatternUi({enabled=false,environment,db,transaction,dispatchExisting,resolveExistingSession,checkTheory,verifyFictionalSource,independentUiScope=false,verifyUiScopeStorage=verifyDerivedPatternUiScopeStorage,verifyStorage=verifyDerivedUiStorage}={}){
 if(typeof dispatchExisting!=='function')throw TypeError('existing dispatch required');
 const closed={ready:false,dispatch:async(req,ingress)=>typeof req?.path==='string'&&req.path.startsWith('/ceshi/api/auth/v1/cognition-pattern')?blocked():dispatchExisting(req,ingress)};
 if(enabled!==true||environment!=='DEV'||![transaction,resolveExistingSession,checkTheory,verifyFictionalSource,verifyStorage].every(f=>typeof f==='function')||await verifyStorage(db)!==true||independentUiScope===true&&await verifyUiScopeStorage(db)!==true)return closed;
 const issued=new WeakMap(),exactScope=createDerivedFictionalScope({enabled:true,environment}),resolveUiScope=makeDerivedPatternUiScope({enabled:independentUiScope,environment});
 async function admitted(tx,proof){
   if(independentUiScope===true){
    const permit=await resolveUiScope(tx,proof);if(!permit)return null;
    const state=(await tx.query(scopeSql,[permit.account_id])).rows[0];if(state?.analysis_enabled!==true)return null;
    const recheck=await resolveUiScope(tx,proof);if(JSON.stringify(recheck)!==JSON.stringify(permit))return null;
    return {account_id:permit.account_id,experiment_id:permit.experiment_id,permission_epoch:permit.source_permission_epoch,ui_action:issued.get(proof)};
   }
   const user=await resolveAdmittedAccount({enabled:true,environment,db:tx})(proof);if(!user)return null;
   const enrollment=await readCognitionEnrollment(tx,user.id);if(!enrollment)return null;
   // Enrollment is a test scope only, never permission for personal analysis.
   const state=(await tx.query(scopeSql,[user.id])).rows[0];if(state?.analysis_enabled!==true)return null;
   const recheck=await resolveAdmittedAccount({enabled:true,environment,db:tx})(proof);if(recheck?.id!==user.id)return null;
   return {account_id:user.id,experiment_id:enrollment.experiment_id,permission_epoch:enrollment.epoch,ui_action:issued.get(proof)};
 }
 const gate=createSourceGate({authorizePurpose:async(tx,auth,purpose,source)=>purpose==='mode_path_analysis'&&(await tx.query(scopeSql,[auth.account_id])).rows[0]?.analysis_enabled===true&&await exactScope(tx,auth,purpose,source)===true&&await verifyFictionalSource(tx,auth,source)===true,authorizeWithdrawal:deny});
 const store=createPatternPathStore({transaction,authorize:admitted,orderByVerifiedDiscussionPosition:true,validateConsent:deny,validateJob:deny,validateIncident:no,validatePattern:no,checkTheory,checkSources:(tx,auth,refs)=>gate.checkBundle(tx,auth,refs,'mode_path_analysis'),validateControl:async(_tx,auth,i)=>auth.ui_action===i.action&&['rename','accept','reject','withdraw'].includes(i.action),validateCompletion:deny});
 const route=createPatternUiBoundary({enabled:true,environment,resolveExistingSession:async cookie=>{const p=await resolveExistingSession(cookie);return p?Object.freeze({...p}):null;},authorizePatternSurface:async(proof,operation)=>{issued.set(proof,operation);return !!await transaction(tx=>admitted(tx,proof));},store});
 return Object.freeze({ready:true,dispatch:async(req,ingress)=>{
  if(typeof req?.path!=='string'||!req.path.startsWith('/ceshi/api/auth/v1/cognition-pattern'))return dispatchExisting(req,ingress);
  if(req.path!=='/ceshi/api/auth/v1/cognition-pattern')return blocked();const {method,path,headers,rawBody,signal}=req;return route({method,url:path,headers,rawBody,signal},ingress===true);
 }});
}
