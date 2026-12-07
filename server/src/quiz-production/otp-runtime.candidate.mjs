import {createHmac,randomBytes} from 'node:crypto';
import {withProductionSmsBudget} from './sms-budget.mjs';

// Unmounted boundary. Does not connect to PostgreSQL, load credentials or make
// a listener. The future bootstrap must verify the production DB identity, role,
// active policy and approved consent page before handing dependencies here.
const HEX32=/^[0-9a-f]{32}$/;
const HEX64=/^[0-9a-f]{64}$/;
const PHONE=/^\+861[3-9][0-9]{9}$/;
const CODE=/^[0-9]{6}$/;
const POLICY=/^prod-quiz-[a-z0-9-]{3,50}$/;
const rejected=()=>({status:'not-verified'});
const reserve='SELECT ef_quiz_otp_prod.reserve($1,$2,$3,$4) AS ok';
const accepted='SELECT ef_quiz_otp_prod.mark_accepted($1,$2) AS ok';
const claim='SELECT ef_quiz_otp_prod.claim($1,$2,$3,$4,$5) AS ok';
const finish='SELECT ef_quiz_otp_prod.finish($1,$2,$3,$4) AS ok';
const redeem=`WITH consumed AS MATERIALIZED
 (SELECT ef_quiz_otp_prod.finish($1,$2,$3,true) AS ok)
 SELECT CASE WHEN ok THEN ef_quiz_accounts_prod.open_verified_session($4,$5,$6) ELSE false END AS ok FROM consumed`;
export function productionSessionDigest(key,token,binding){
 if(!Buffer.isBuffer(key)||key.length!==32||typeof token!=='string'||!HEX64.test(token)||
    typeof binding!=='string'||!HEX64.test(binding))return null;
 return createHmac('sha256',key).update('ef-quiz-prod:session\0'+token+'\0'+binding).digest('hex');
}
export function createProductionOtp({db, upstream, active, policy, keys, bytes=randomBytes}){
 const names=['phone','browser','account','session','budget'];
 const values=names.map(name=>keys?.[name]);
 if(values.some(v=>!Buffer.isBuffer(v)||v.length!==32||v.every(b=>b===v[0]))||
    new Set(values.map(v=>v.toString('hex'))).size!==names.length||typeof bytes!=='function')
  throw new TypeError('invalid production OTP keys');
 const [phoneKey,browserKey,accountKey,sessionKey,budgetKey]=values.map(v=>Buffer.from(v));
 const digest=(key,label,value)=>createHmac('sha256',key).update('ef-quiz-prod:'+label+'\0'+value).digest('hex');
 const digestPhone=value=>digest(phoneKey,'challenge-phone',value);
 const digestBrowser=value=>digest(browserKey,'browser',value);
 const digestAccount=value=>digest(accountKey,'account',value);
 const randomHex=n=>bytes(n).toString('hex');
 const provider=withProductionSmsBudget({db,provider:upstream,budgetKey,isActive:active});
 if(!POLICY.test(policy)||[active,randomHex,digestPhone,digestBrowser,digestAccount,digestSession].some(f=>typeof f!=='function')||
  typeof db?.query!=='function'||typeof provider?.send!=='function'||typeof provider?.verify!=='function') throw new TypeError('invalid OTP dependencies');
 const okay=async(sql,args)=>{const r=await db.query(sql,args);return r?.rows?.length===1&&r.rows[0]?.ok===true};
 const live=()=>active()===true;
 const valid=(r)=>live()&&r?.consent===true&&typeof r.phone==='string'&&PHONE.test(r.phone)&&typeof r.bind==='string'&&HEX64.test(r.bind);
 const pair=r=>[digestPhone(r.phone),digestBrowser(r.bind)];
 const hex=(r,v)=>typeof v==='string'&&r.test(v);
 return Object.freeze({
  async send(r){
   try{
    if(!valid(r))return rejected();
    const [p,b]=pair(r),ch=randomHex(16);
    if(![p,b].every(v=>hex(HEX64,v))||!hex(HEX32,ch)||!await okay(reserve,[p,b,ch,policy])||!live())return rejected();
    const s=await provider.send({phone:r.phone,outId:ch,ttlSeconds:300});
    if(s?.status!=='accepted'||s.outId!==ch||!live()||!await okay(accepted,[p,ch]))return rejected();
    return {status:'pending',challengeId:ch};
   }catch{return rejected();}
  },
  async verify(r){
   try{
    if(!valid(r)||!hex(CODE,r.code)||!hex(HEX32,r.challengeId))return rejected();
    const [p,b]=pair(r),ch=r.challengeId,lease=randomHex(16),token=randomHex(32),t=productionSessionDigest(sessionKey,token,r.bind),account=digestAccount(r.phone);
    if(![p,b,token,t,account].every(v=>hex(HEX64,v))||!hex(HEX32,lease)||!await okay(claim,[p,b,ch,policy,lease]))return rejected();
    let v=null;try{if(live())v=await provider.verify({phone:r.phone,code:r.code,outId:ch});}catch{}
    if(!live()||v?.status!=='pass'||v.outId!==ch){
      const explicitIncorrect=live()&&v?.status==='incorrect'&&v.outId===ch;
      await okay(finish,[p,ch,lease,!explicitIncorrect]);return rejected();
    }
    if(!await okay(redeem,[p,ch,lease,account,t,policy]))return rejected();
    return live() ? {status:'verified',session:token} : rejected();
   }catch{return rejected();}
  },
 });
}
