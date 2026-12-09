import {createProductionOtp} from './otp-runtime.candidate.mjs';
import {createProductionReports} from './report-runtime.candidate.mjs';
import {createProductionQuizTransport} from './http-transport.candidate.mjs';

// Review candidate. No listener, credential discovery, cloud calls, default
// credential profiles, migrations, or production DB driver are included.
export const productionTarget=Object.freeze({
 database:'ef_quiz_prod',user:'ef_quiz_prod_runtime',host:'/run/ef-quiz-postgres-prod',port:55440,
 site:'ceshi.douhaoyu.cn',ingressPath:'/run/ef-quiz-production/http.sock',
});

const HEX=/^[a-f0-9]{64}$/;
const REF=/^prod\/ceshi\/account\/[a-z0-9-]{4,64}$/;
const VERSION=/^prod-quiz-[a-z0-9-]{3,50}$/;
const status=(s)=>({status:s});
const checkType=(r,x)=>typeof x==='string'&&r.test(x);
const unavailable=createProductionQuizTransport();
const off=()=>Object.freeze({
 enabled:false,dispatch:unavailable,health:async()=>status('disabled'),close:async()=>{},
});

// An unprivileged, local peer must be the only reachable database identity.
// Check the protected surface with SELECT only. Connection identity must also
// be enforced by the later native connector; no inbound input supplies target.
const identity=
 "SELECT current_database()=$1 AND current_user=$2 AND session_user=$2"+
 " AND inet_server_addr() IS NULL AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)"+
 " AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid)"+
 " AND NOT EXISTS (SELECT FROM pg_catalog.pg_database d WHERE d.datname=current_database() AND d.datdba=r.oid)"+
 " AND (SELECT count(*) FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('ef_quiz_accounts_prod','ef_quiz_otp_prod','ef_quiz_sms_prod'))=3"+
 " AND NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('ef_quiz_accounts_prod','ef_quiz_otp_prod','ef_quiz_sms_prod')"+
 " AND (n.nspowner=r.oid OR pg_catalog.has_schema_privilege(current_user,n.oid,'CREATE')))"+
 " AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace"+
 " WHERE n.nspname IN ('ef_quiz_accounts_prod','ef_quiz_otp_prod','ef_quiz_sms_prod') AND c.relkind IN ('r','p','v','m','f')"+
 " AND (c.relowner=r.oid OR pg_catalog.has_table_privilege(current_user,c.oid,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')))"+
 " AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace"+
 " WHERE n.nspname IN ('ef_quiz_accounts_prod','ef_quiz_otp_prod','ef_quiz_sms_prod') AND c.relkind='S'"+
 " AND (c.relowner=r.oid OR pg_catalog.has_sequence_privilege(current_user,c.oid,'USAGE, SELECT, UPDATE')))"+
 " AND (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace"+
 " WHERE (n.nspname,p.proname) IN ("+
 "('ef_quiz_accounts_prod','open_verified_session'),('ef_quiz_accounts_prod','close_session'),"+
 "('ef_quiz_accounts_prod','session_active'),('ef_quiz_accounts_prod','store_report'),"+
 "('ef_quiz_accounts_prod','read_reports'),('ef_quiz_accounts_prod','read_receipt'),"+
 "('ef_quiz_otp_prod','reserve'),('ef_quiz_otp_prod','mark_accepted'),('ef_quiz_otp_prod','claim'),('ef_quiz_otp_prod','finish'),"+
 "('ef_quiz_sms_prod','reserve_send')) AND p.proowner<>r.oid AND p.prosecdef"+
 " AND pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE'))=11 AS ready"+
 " FROM pg_catalog.pg_roles r WHERE r.rolname=current_user";

export async function prepareProductionQuiz({
 env={},readApprovedManifest,connectPeer,loadKeySet,loadSms,security,
}={}){
 if(env.EF_QUIZ_PROD_MODE!=='approved-public-ceshi')return off();
 if(Object.keys(env).some(k=>k.startsWith('PG')||k.startsWith('EF_QUIZ_')&&
    k!=='EF_QUIZ_PROD_MODE'&&k!=='EF_QUIZ_PROD_MANIFEST'))return off();
 if(!checkType(HEX,env.EF_QUIZ_PROD_MANIFEST)||
    [readApprovedManifest,connectPeer,loadKeySet,loadSms].some(x=>typeof x!=='function')||
    typeof security?.active!=='function')return off();
 let db,open=false;
 async function close(){
  open=false;
  const current=db;db=null;
  try{await current?.end?.();}catch{ /* no diagnostics with credentials */ }
 }
 const allowed=()=>{try{return security.active()===true;}catch{return false;}};
 try{
  if(!allowed())return off();
  // Only the protected, local manifest reader may establish approval. The
  // hash is matched against the pinned release, never treated as approval itself.
  const m=await readApprovedManifest(env.EF_QUIZ_PROD_MANIFEST);
  if(m?.verified!==true||m.digest!==env.EF_QUIZ_PROD_MANIFEST||m.site!==productionTarget.site||
     !checkType(REF,m.accountReference)||!checkType(VERSION,m.consentVersion)||!allowed())return off();
  db=await connectPeer(productionTarget);
  db.on?.('error',()=>{open=false;});
  const healthCheck=async()=>{
    const r=await db.query(identity,[productionTarget.database,productionTarget.user]);
    return r?.rows?.length===1&&r.rows[0]?.ready===true;
  };
  if(!await healthCheck()||!allowed()){await close();return off();}
  const loaded=await loadKeySet(m.accountReference);
  if(loaded?.reference!==m.accountReference||!allowed()){await close();return off();}
  const sms=await loadSms(m.digest);
  if(typeof sms?.send!=='function'||typeof sms?.verify!=='function'||!allowed()){await close();return off();}
  const active=()=>open&&allowed();
  const service={
   ...createProductionOtp({db,upstream:sms,active,policy:m.consentVersion,keys:loaded.keys}),
   ...createProductionReports({db,active,sessionKey:loaded.keys.session}),
  };
  const dispatch=createProductionQuizTransport({service,enabled:true});
  open=true;
  return Object.freeze({
   enabled:true,
   dispatch:(request,fromNativeEdge)=>active()&&fromNativeEdge===true?dispatch(request,true):unavailable(),
   health:async()=>{
    if(!active())return status('unavailable');
    try{if(await healthCheck()&&active())return status('ready');}catch{}
    open=false;
    return status('unavailable');
   },
   close,
  });
 }catch{await close();return off();}
}
