export function protectPendingPathWrite({transaction, currentScope}={}){
 if(typeof transaction!=='function'||typeof currentScope!=='function')throw TypeError('missing transaction or verified scope');
 const same=(a,b)=>a&&b&&['owner','session','thread'].every(k=>typeof a[k]==='string'&&a[k]===b[k]);
 return async function usingVerifiedScope(proof,expected,signal,write){
  const stale=Symbol('path-scope-ended');
  const check=async()=>{if(signal?.aborted||!same(expected,await currentScope(proof))||signal?.aborted)throw stale;};
  try{
   await check();
   return await transaction(async db=>{
    await check();
    const value=await write(db);
    await check(); // throwing here forces the transaction adapter to roll back
    return value;
   });
  }catch(err){if(err===stale)return {status:'not-current'};throw err;}
 };
}