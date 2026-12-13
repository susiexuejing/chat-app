import { createHmac } from 'node:crypto';

const phonePattern=/^\+861[3-9]\d{9}$/;
const denied=()=>({status:'not-verified'});
export const RESERVE_PRODUCTION_SEND='SELECT ef_quiz_sms_prod.reserve_send($1) AS reserved';

// This component does not create a database connection, credentials, listener, or policy.
// The later runtime must prove a dedicated production connection and independently
// authenticate/limit challenge verification before passing a provider here.
export function withProductionSmsBudget({db, provider, budgetKey, isActive}) {
  if(typeof db?.query!=='function'||typeof provider?.send!=='function'||typeof provider?.verify!=='function'||
     !Buffer.isBuffer(budgetKey)||budgetKey.length!==32||typeof isActive!=='function')
    throw new TypeError('Production SMS requires a dedicated budget, sender and activation guard');
  const key=Buffer.from(budgetKey);
  const eligible=req=>isActive()===true&&typeof req?.phone==='string'&&phonePattern.test(req.phone);
  return Object.freeze({
    async send(req){
      try {
        if(!eligible(req))return denied();
        const digest=createHmac('sha256',key).update('ef-quiz-prod-sms-budget\0'+req.phone).digest('hex');
        const r=await db.query(RESERVE_PRODUCTION_SEND,[digest]);
        if(r?.rows?.length!==1||r.rows[0]?.reserved!==true||!eligible(req))return denied();
        // A failed or uncertain send stays charged against both caps; there is no automatic retry.
        return await provider.send(req);
      }catch{return denied();}
    },
    async verify(req){
      try{return eligible(req)?await provider.verify(req):denied();}
      catch{return denied();}
    },
  });
}
