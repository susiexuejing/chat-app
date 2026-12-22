import {pendingPathsPg} from './pending-pg.mjs';
const id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const scopeMatch=(a,b)=>a?.capture===true&&b?.capture===true&&a.active===true&&b.active===true&&
 ['owner','session','thread'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k]);
const closed=()=>({status:'not-current'});
export function makeStandingPendingWriter({enabled=false,environment,transaction,resolveCurrent}={}){
 if(enabled!==true||environment!=='DEV'||typeof transaction!=='function'||typeof resolveCurrent!=='function')return async()=>closed();
 return async function write(proof,scope,preview,signal){
  const anchor=preview?.anchor;
  if(!id.test(anchor??'')||signal?.aborted)return closed();
  // The anchor is the exact verified source turn, not a browser episode ID.
  // If consent is repeated while referencing the same source, return that
  // already-saved record without changing its note, reaction, or revision.
  const plan={kind:'save-pending-once',episode:anchor,summary:{event:preview.event,reaction:preview.reaction}};
  try{
   return await transaction(async db=>{
    if(!scopeMatch(scope,await resolveCurrent(proof,db))||signal?.aborted)return closed();
    const paths=pendingPathsPg(db);
    const response=await paths.insert(proof,anchor,plan);
    if(signal?.aborted||!scopeMatch(scope,await resolveCurrent(proof,db))||signal?.aborted)throw Error('rollback stale scope');
    if(response.status==='saved')return response;
    const existing=await paths.resolveSave(proof,{origin:anchor,episode:anchor});
    if(signal?.aborted||!scopeMatch(scope,await resolveCurrent(proof,db))||signal?.aborted)throw Error('rollback stale scope');
    return existing.status==='saved'?existing:closed();
   });
  }catch{return {status:'check-saved'};}
 };
}
