import {composeGenericAccountConversation} from './composeGenericAccountConversation.mjs';
import {composeStandingDevPath} from './overlay/composeStandingDevPath.mjs';
import {verifyGenericStandingStorage} from './generic-standing-storage.mjs';
import {createChatHistoryPg} from './chatHistoryPg.mjs';
import {verifyAccountHistoryStorage} from './accountHistoryBoundary.mjs';

// One opt-in patch point for the independent standing DEV account runtime.
// Call with its current PG pool and existing cookie resolver. The activation
// caller keeps the current signed dispatcher unless ready is strictly true.
export async function preparePairedStandingDispatcher({
 enabled=false,environment,db,transaction,dispatchQuiz,resolveExistingSession,
 connectBudgetHandoff,verifyBudgetChannel,historyEnabled=false,now=Date.now,
}={}){
 const blocked=(reason)=>Object.freeze({ready:false,reason});
 if(enabled!==true||environment!=='DEV')return blocked('disabled');
 if(typeof db?.query!=='function'||![transaction,dispatchQuiz,resolveExistingSession,connectBudgetHandoff,verifyBudgetChannel,now]
   .every(f=>typeof f==='function'))return blocked('missing-dependencies');
 try{
   if(await verifyGenericStandingStorage({environment,db})!==true)return blocked('storage');
   if(await verifyBudgetChannel()!==true)return blocked('shared-budget');
   if(historyEnabled===true&&await verifyAccountHistoryStorage(db)!==true)return blocked('history-storage');
   const history=historyEnabled===true?createChatHistoryPg({db,transaction}):undefined;
   const generic=composeGenericAccountConversation({enabled:true,environment,db,transaction,now,
      verifyStorage:()=>verifyGenericStandingStorage({environment,db}),connectBudgetHandoff,history});
   if(!generic)return blocked('account');
   let prepared=false;
   const dispatch=await composeStandingDevPath({enabled:true,environment,db,dispatchQuiz,
     resolveExistingSession,freeformEnabled:true,genericRequested:true,accountConversation:generic.accountConversation,
     async bindGenericStanding(args){
       const result=await generic.bindGenericStanding(args);
       prepared=result.ready===true;
       return result;
     }});
   return prepared?Object.freeze({ready:true,dispatch}):blocked('standing-account');
 }catch{return blocked('standing-account');}
}
