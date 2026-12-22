import {randomUUID} from 'node:crypto';
import {resolveAdmittedAccount} from './fixture-scope-ef399.mjs';
import {createDevThreadRegistry} from './conversationRegistry.mjs';
import {createAccountConversationBoundary} from './accountConversationBoundary.mjs';
import {protectPendingPathWrite} from './scopedPathTransaction.mjs';
import {prepareStandingFreeformAccount} from './prepareStandingFreeformAccount.mjs';

export function composeThreadScopedAccount({
 enabled=false,environment,db,transaction,resolveApproval,guardedDispatch,dispatch,onUsage,now=Date.now,
}={}){
 if(enabled!==true||environment!=='DEV'||![transaction,resolveApproval,guardedDispatch,dispatch,onUsage,now].every(x=>typeof x==='function'))return undefined;
 const admitted=resolveAdmittedAccount({db,enabled,environment});
 const registry=createDevThreadRegistry({newId:randomUUID,now});
 const account=async verified=>{
   const found=await admitted(verified);
   return found?{owner:found.id,session:verified.sessionDigest}:null;
 };
 const resolveScope=async scoped=>{
   const verified=await account(scoped);
   return verified?registry.resolve(verified,scoped.conversation):null;
 };
 const scopedTx=protectPendingPathWrite({transaction,currentScope:resolveScope});
 const prepared=prepareStandingFreeformAccount({enabled,environment,resolveScope,
   resolveApproval:async scoped=>{
     const scope=await resolveScope(scoped);
     return scope?resolveApproval(scoped,scope):null;
   },
   guardedDispatch,dispatch,onUsage,now,
   transaction:async (write,scoped)=>{
     const scope=await resolveScope(scoped);
     if(!scope)return {status:'not-current'};
     return scopedTx(scoped,scope,undefined,write);
   },
 });
 if(!prepared)return undefined;
 const trusted=p=>Object.freeze({browserDigest:p.verified.browserDigest,sessionDigest:p.verified.sessionDigest,conversation:p.conversation});
 const accountConversation=createAccountConversationBoundary({enabled,registry,resolveAccount:account,
   turn:(p,input,signal)=>prepared.accountTurn(trusted(p),input,signal),
   acknowledge:(p,id,signal)=>prepared.acknowledgeShown(trusted(p),id,signal),
 });
 return Object.freeze({accountConversation});
}