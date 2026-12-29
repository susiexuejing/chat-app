import {createReadOnlyHistory} from './readOnlyHistory.mjs';
import {prepareReadOnlyScope} from './readOnlyScope.mjs';
// Runtime provides the existing authenticated resolver and unchanged app dispatch.
// Any unavailable or invalid configuration leaves the prior dispatch intact.
export async function prepareReadOnly({standing=false,enabled=false,paidRequested=false,db,owner,until,dispatchExisting,resolveExistingSession,makeHistory,verifyHistoryStorage}={}){
 if(typeof dispatchExisting!=='function')throw new TypeError('missing existing dispatcher');
 if(standing!==true||enabled!==true||paidRequested!==false)return dispatchExisting;
 if(![resolveExistingSession,makeHistory,verifyHistoryStorage].every(f=>typeof f==='function'))return dispatchExisting;
 try {
  const scope=await prepareReadOnlyScope({dev:true,enabled,db,owner,until});
  if(!scope||await verifyHistoryStorage(db)!==true)return dispatchExisting;
  const history=makeHistory({db,transaction:async()=>{throw Error('writes unavailable');}});
  return createReadOnlyHistory({enabled,environment:'DEV',dispatchExisting,resolveExistingSession,
     authorizeFixtureAccount:async proof=>Boolean(await scope(proof)),resolveAdmittedAccount:scope,history});
 }catch{return dispatchExisting;}
}
