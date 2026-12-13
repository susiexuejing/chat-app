import {timingSafeEqual} from 'node:crypto';
import {phoneDigest} from '../../qa/ef394-pnvs-offline/pnvs-preflight.mjs';

const DAY=86400000, BEIJING=28800000, ORIGIN='https://dev.douhaoyu.cn', PREFIX='/ceshi/';
const hex=/^[a-f0-9]{64}$/;
export function readStandingDevPlan(raw,now=Date.now) {
  if(typeof raw!=='string'||raw.length>512)throw new Error('invalid daily DEV plan');
  const p=JSON.parse(raw);
  if(!p || Object.keys(p).sort().join(',')!=='from,release,runId,subjects,until' ||
     !Number.isSafeInteger(p.from)||p.from<=0||!Number.isSafeInteger(p.until)||
     (p.from+BEIJING)%DAY!==0||p.until-p.from!==DAY||
     !hex.test(p.release??'')||!Array.isArray(p.subjects)||p.subjects.length!==1)
    throw new Error('invalid daily DEV plan');
  const day=new Date(p.from+BEIJING).toISOString().slice(0,10).replaceAll('-','');
  if(p.runId!=='standing-dev-'+day)throw new Error('invalid DEV day identifier');
  const s=p.subjects[0];
  if(!s||Object.keys(s).sort().join(',')!=='digest,limit'||!hex.test(s.digest??'')||s.limit!==3)
    throw new Error('invalid DEV recipient or allowance');
  const isActive=()=>{const t=now();return Number.isSafeInteger(t)&&p.from<=t&&t<p.until;};
  if(!isActive())throw new Error('inactive daily DEV plan');
  const normalized={...p,enabled:true,environment:'development',origin:ORIGIN,prefix:PREFIX};
  return {plan:normalized,isActive};
}
export function createStandingPreflight({plan,phoneKey,reserve,isActive}) {
  if(!Buffer.isBuffer(phoneKey)||phoneKey.length!==32||
     typeof reserve!=='function'||typeof isActive!=='function')throw new TypeError('trusted DEV prerequisites required');
  const {from,until,runId,release}=plan;
  const subjectDigest=plan.subjects[0].digest;
  const allowed=Buffer.from(subjectDigest,'hex');
  return async ({origin,prefix,releaseId,phone,operation})=>{
    try {
      if(!isActive()||origin!==ORIGIN||prefix!==PREFIX||releaseId!==release||
         !['send','verify'].includes(operation))return false;
      if(!timingSafeEqual(Buffer.from(phoneDigest(phoneKey,phone),'hex'),allowed))return false;
      return await reserve({runId,release,from,until,operation,subjectDigest,limit:3})===true&&isActive();
    }catch{return false;}
  };
}
