import {approvedBankRevision,approvedScore,summarize} from '../../qa/ef394-pnvs-offline/approved-quiz93.mjs';
import {productionSessionDigest} from './otp-runtime.candidate.mjs';

// No HTTP listener or DB bootstrap. A later trusted production transport must
// supply the two HttpOnly cookies and convert personality choices by question ID.
const ns='ef_quiz_accounts_prod';
const anonymous=()=>({status:'login-required'});
const busy=()=>({status:'try-again'});
const invalid=()=>({status:'invalid-submission'});
const validId=/^[0-9a-f]{32}$/;
const winners=['A','B','C','D'];
const format=(test,row)=>{
 const id=String(row.report_id);
 return test==='personality'?{id,...summarize(row.content.scores)}:
  {id,winners:[...row.content.winners],createdAt:new Date(row.created_at).toISOString()};
};
export function createProductionReports({db,active,sessionKey}){
 if(typeof db?.query!=='function'||typeof active!=='function'||!Buffer.isBuffer(sessionKey)||sessionKey.length!==32)
  throw new TypeError('invalid production report dependencies');
 const key=Buffer.from(sessionKey);
 function sessionFor(req){return active()===true?productionSessionDigest(key,req?.session,req?.bind):null;}
 const authorized=async t=>(await db.query('SELECT '+ns+'.session_active($1) AS ok',[t])).rows[0]?.ok===true;
 async function read(test,req){
  const t=sessionFor(req);if(!t)return anonymous();
  try{
   if(!await authorized(t))return anonymous();
   const {rows}=await db.query('SELECT * FROM '+ns+'.read_reports($1,$2)',[t,test]);
   if(active()!==true)return anonymous();
   return test==='personality'?{status:'signed-in',report:rows.length?format(test,rows[0]):null}:
    {status:'signed-in',kindnessHistory:rows.map(row=>format(test,row))};
  }catch{return busy();}
 }
 async function save(test,req){
  const t=sessionFor(req);if(!t)return anonymous();
  const {submissionId,answers}=req;
  if(typeof submissionId!=='string'||!validId.test(submissionId)||!Array.isArray(answers))return invalid();
  let doc;
  if(test==='personality'){
   try{doc={scores:approvedScore(answers),bankRevision:approvedBankRevision};}catch{return invalid();}
  }else{
   if(answers.length!==5||[...answers].some(a=>!winners.includes(a)))return invalid();
   const counts=winners.map(k=>answers.filter(x=>x===k).length);
   doc={winners:winners.filter((_,i)=>counts[i]===Math.max(...counts))};
  }
  try{
   const {rows:[row]}=await db.query('SELECT '+ns+'.store_report($1,$2,$3,$4::jsonb) AS id',[t,test,submissionId,JSON.stringify(doc)]);
   if(active()!==true)return anonymous();
   if(row?.id==null)return await authorized(t)?{status:'submission-conflict'}:anonymous();
   const {rows:[receipt]}=await db.query('SELECT * FROM '+ns+'.read_receipt($1,$2,$3::bigint)',[t,test,row.id]);
   if(!receipt||active()!==true)return anonymous();
   return test==='personality'?{status:'saved',report:format(test,receipt)}:{status:'saved',kindnessReport:format(test,receipt)};
  }catch{return busy();}
 }
 return Object.freeze({
  read:req=>read('personality',req),save:req=>save('personality',req),
  readKindness:req=>read('kindness',req),saveKindness:req=>save('kindness',req),
  async logout(req){
   const t=sessionFor(req);
   try{if(t)await db.query('SELECT '+ns+'.close_session($1)',[t]);return {status:'signed-out'};}
   catch{return busy();}
  },
 });
}
