// Optional DEV-only boundary; no provider invocation on a save action.
// Caller supplies proven latest shown reply and transactional SQL writer.
const eq=(a,b)=>a?.active===true&&b?.active===true&&a.capture===true&&b.capture===true&&
 ['owner','session','thread'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k]);
export function makePreviewCommit({enabled=false,environment,resolve,currentShown,receipts,write}={}){
 if(enabled!==true||environment!=='DEV')return async()=>({status:'not-found'});
 if(![resolve,currentShown,receipts?.take,write].every(x=>typeof x==='function'))throw TypeError('trusted dependencies required');
 return async (proof,selection,signal)=>{
  if(signal?.aborted)return {status:'not-current'};
  const scope=await resolve(proof);
  if(!eq(scope,scope)||signal?.aborted)return {status:'not-current'};
  const latest=await currentShown(proof);
  if(signal?.aborted||!eq(scope,await resolve(proof))||signal?.aborted)return {status:'not-current'};
  const p=receipts.take(scope,selection,latest);
  if(!p)return {status:'not-current'};
  if(!eq(scope,await resolve(proof))||signal?.aborted)return {status:'not-current'};
  try {
   const result=await write(proof,scope,p,signal);
   if(signal?.aborted||!eq(scope,await resolve(proof)))return {status:'check-saved'};
   return result?.status==='saved'?{status:'saved'}:
     result?.status==='check-saved'?{status:'check-saved'}:{status:'not-current'};
  }catch {
   // Cannot distinguish commit+lost reply from a rollback. Never resend or
   // present a success without a receipt; refreshing owned records is safe.
   return {status:'check-saved'};
  }
 };
}
