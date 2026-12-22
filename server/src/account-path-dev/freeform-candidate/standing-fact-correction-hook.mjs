import {proposeDirectFactCorrection} from './proposal.mjs';
import {planConfirmedFact} from './plan.mjs';
import {pendingPathsPg} from './pending-pg.mjs';
const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const switched=/(?:^|[。！？，,])\s*(?:换个话题|先说别的|另外一件事|说到别的|不聊这个)/u;
const scopeKey=s=>s?.active===true&&s.capture===true&&['owner','session','thread'].every(k=>typeof s[k]==='string'&&s[k])
 ?JSON.stringify([s.owner,s.session,s.thread]):null;
const skipped=()=>({status:'not-current'});

export function createStandingFactCorrectionHook({enabled=false,environment,now=Date.now,
 resolveScope,currentShown,transaction,pathAdapter=pendingPathsPg}={}){
 const live=enabled===true&&environment==='DEV'&&[now,resolveScope,currentShown,transaction,pathAdapter].every(x=>typeof x==='function');
 const rows=new Map();
 const get=(scope)=>{
  const k=scopeKey(scope), t=now();
  if(!live||!k||!Number.isSafeInteger(t))return null;
  for(const [old,value] of rows)if(value.until<=t||value.at>t)rows.delete(old);
  return {k,t};
 };
 return Object.freeze({
  remember(scope,origin,row){
   const key=get(scope);if(!key||!ID.test(origin??'')||row?.status!=='saved'||!ID.test(row.id??''))return false;
   if(!rows.has(key.k)&&rows.size>=32)return false;
   rows.set(key.k,{origin,id:row.id,at:key.t,until:key.t+120000});return true;
  },
  reset(scope){const k=scopeKey(scope);if(k)rows.delete(k);},
  async afterShown(proof,scope,displayed,signal){
   const key=get(scope);
   if(!key||signal?.aborted||displayed?.visibility!=='shown'||displayed.verdict!=='complete-visible'||
      displayed.captureConfirmed!==true||displayed.owner!==scope.owner||displayed.thread!==scope.thread)return skipped();
   const raw=displayed.userText;
   if(typeof raw!=='string')return skipped();
   if(switched.test(raw)){rows.delete(key.k);return skipped();}
   const a=rows.get(key.k);
   if(!a||await currentShown(proof)!==displayed.requestId||signal?.aborted)return skipped();
   try{
    return await transaction(async db=>{
     const active=await resolveScope(proof,db);
     if(scopeKey(active)!==key.k||rows.get(key.k)!==a||signal?.aborted)return skipped();
     const paths=pathAdapter(db),found=await paths.anchor(proof,a.origin);
     if(!found||found.id!==a.id||found.account!==scope.owner||found.linked!==true)return skipped();
     const target={...found,thread:scope.thread};
     const claim=proposeDirectFactCorrection({turn:{role:'user',thread:scope.thread,finalized:true,displayed:true,topicChanged:false,text:raw},
        anchors:[target],thread:scope.thread});
     if(!claim||signal?.aborted||await currentShown(proof)!==displayed.requestId||rows.get(key.k)!==a||signal?.aborted)return skipped();
     const plan=planConfirmedFact({scope:{...active,account:active.owner},target,confirmed:{...claim,explicit:true}});
     if(plan.kind!=='update-original')return skipped();
     const result=await paths.correct(proof,a.origin,plan);
     if(signal?.aborted||scopeKey(await resolveScope(proof,db))!==key.k||rows.get(key.k)!==a||signal?.aborted)throw Error('rollback stale correction');
     return result;
    });
   }catch{return {status:'check-saved'};}
  },
 });
}
