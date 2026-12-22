const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Existing /note and /unlink handlers only. When enabled, the injected
// transaction resolves own, current rows before dispatching one mutation.
// It must enforce live account + revision again at the actual SQL operation.
export function wrapPendingMutations({enabled=false,base,withVerifiedPath}={}){
 if(enabled!==true||typeof withVerifiedPath!=='function')return base;
 if(typeof base?.editNote!=='function'||typeof base?.unlinkObservation!=='function')return base;
 const notCurrent=()=>({status:'not-current'});
 const choose=(operation)=>async (verified,input)=>{
   const expected=operation==='note'?['id','revision','note']:['id','revision'];
   if(!input||Object.keys(input).length!==expected.length||!expected.every(k=>Object.hasOwn(input,k))||
      !uuid.test(input.id??'')||!Number.isSafeInteger(input.revision)||input.revision<1||
      (operation==='note'&&(typeof input.note!=='string'||Array.from(input.note).length>500)))return {status:'invalid-request'};
   try{
    return await withVerifiedPath(verified,input.id,async ({owner,rows,applyLegacy,applyPending}={})=>{
     if(!owner||!Array.isArray(rows)||rows.length!==1)return notCurrent();
     const [row]=rows;
     if(row.owner!==owner||row.id!==input.id||row.revision!==input.revision||row.unlinked!==false)return notCurrent();
     const apply=row.store==='legacy'?applyLegacy:row.store==='pending'?applyPending:null;
     if(typeof apply!=='function')return notCurrent();
     // Passing only the existing request envelope avoids accepting an owner or
     // duplicate store selector from the client.
     return apply(operation,Object.freeze({...input}));
    })??notCurrent();
   }catch{return {status:'try-again'};}
 };
 return Object.freeze({...base,editNote:choose('note'),unlinkObservation:choose('unlink')});
}
