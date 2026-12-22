import {randomUUID} from 'node:crypto';
import {resolveAdmittedAccount} from './fixture-scope-ef399.mjs';
import {createAccountCapturePreference} from './accountCapturePreference.mjs';
import {createDevThreadRegistry} from './conversationRegistry.mjs';
import {createAccountConversationBoundary} from './accountConversationBoundary.mjs';
import {bindVisibleAccountContext} from './bindVisibleAccountContext.mjs';
import {createAccountVisibleTurnBook} from './accountVisibleTurnBook.mjs';
import {createAccountReplyAdapter} from './accountReplyAdapter.mjs';
import {createDevAccountTurn} from './overlay/accountTurn.mjs';
import {createStandingGenericPathService} from './standing-generic-path-service.mjs';
import {pendingPathsPg} from './pending-pg.mjs';

const same=(a,b)=> Boolean(a&&b&&a.owner===b.owner&&a.thread===b.thread&&a.session===b.session);

// DEV composition only. The existing app must supply the sole budget-owning
// sender; there is intentionally no fallback sender, key, listener or ledger.
export function composeGenericAccountConversation({
 enabled=false,environment,db,transaction,verifyStorage,sendWithSharedBudget,connectBudgetHandoff,onUsage=()=>{},now=Date.now,
}={}){
 if(enabled!==true||environment!=='DEV'||typeof db?.query!=='function'||
    ![transaction,verifyStorage,onUsage,now].every(f=>typeof f==='function')||
    (typeof sendWithSharedBudget==='function')===(typeof connectBudgetHandoff==='function'))return undefined;
 const registry=createDevThreadRegistry({newId:randomUUID,now});
 const admission=(target=db)=>resolveAdmittedAccount({enabled:true,environment,db:target});
 const resolveAccount=async (proof,target=db)=>{
   const admitted=await admission(target)(proof);
   return admitted?{owner:admitted.id,session:proof.sessionDigest}:null;
 };
 const resolveRegistry=async(proof,target=db)=>{
   const account=await resolveAccount(proof,target);
   return account?registry.resolve(account,proof.conversation):null;
 };
 const sender=typeof connectBudgetHandoff==='function'?connectBudgetHandoff({resolveScope:resolveRegistry}):sendWithSharedBudget;
 if(typeof sender!=='function')return undefined;
 const resolveThread=async(proof,target=db)=>{
   const first=await resolveRegistry(proof,target);
   if(!first)return null;
   const preference=createAccountCapturePreference({enabled:true,environment,db:target});
   const capture=await preference.read(proof);
   if(!same(first,await resolveRegistry(proof,target)))return null;
   return {...first,active:true,capture:capture.status==='ready'&&capture.captureEnabled===true};
 };
 const flatten=(proof,conversation)=>Object.freeze({
   browserDigest:proof.browserDigest,sessionDigest:proof.sessionDigest,conversation,
 });
 let generic=null;
 const context=bindVisibleAccountContext({resolveScope:resolveRegistry,book:createAccountVisibleTurnBook({now}),previewHooks:{
   async onCompleted(proof,scope,result,input,previous,signal){
     const live=await resolveThread(proof);
     return generic?.ready&&same(live,scope)&&!signal?.aborted?
       generic.replyHooks.onCompleted(proof,live,result,input,previous,signal):result;
   },
   async afterShown(proof,scope,displayed,signal){
     const live=await resolveThread(proof);
     if(generic?.ready&&same(live,scope)&&!signal?.aborted)
       await generic.replyHooks.afterShown(proof,live,displayed,signal);
   },
 }});
 const generate=createAccountReplyAdapter({enabled:true,readOwnedTurnContext:context.readOwnedTurnContext,
   sendAdmitted:async payload=>{
     if(!generic?.ready||payload.signal?.aborted||!same(payload.scope,await resolveRegistry(payload.verifiedSession))||payload.signal?.aborted)
       return {choices:[]};
     return sender(payload);
   }});
 const turn=context.wrapTurn(createDevAccountTurn({enabled:true,requirePreviewConsent:true,generate,onUsage,now,
   reserve:async proof=>generic?.ready&&(await resolveRegistry(proof))?'admitted':'login-required',
   compare:async()=>null,store:{recordObservation:async()=>({status:'path-disabled'})},
 }));
 const accountConversation=createAccountConversationBoundary({enabled:true,registry,resolveAccount,
   turn:(p,input,signal)=>turn(flatten(p.verified,p.conversation),input,signal),
   acknowledge:(p,id,signal)=>context.acknowledgeShown(flatten(p.verified,p.conversation),id,signal),
 });
 const bindGenericStanding=async({baseStore,bindStore,dispatchStanding,resolveExistingSession}={})=>{
   if(typeof resolveExistingSession!=='function')return {ready:false};
   const resolveRequestProof=async(cookie,conversation)=>{
     const verified=await resolveExistingSession(cookie);
     if(!verified)return null;
     const proof=flatten(verified,conversation);
     return (await resolveRegistry(proof))?proof:null;
   };
   const resolveReadIdentity=async(cookie,signal)=>{
     const proof=await resolveExistingSession(cookie);
     const account=!signal?.aborted&&proof?await resolveAccount(proof):null;
     return account?{...account,active:true,fixture:true,proof}:null;
   };
   generic=await createStandingGenericPathService({enabled:true,environment,verifyStorage,transaction,
     baseStore,bindStore,dispatchStanding,resolveThread,resolveRequestProof,resolveReadIdentity,
     currentComplete:context.latestCompleted,currentShown:context.latestShown,newId:randomUUID,now,
     listOwnedPending:async(owner,session,signal,proof)=>{
       if(signal?.aborted||proof?.sessionDigest!==session)return null;
       const found=await pendingPathsPg(db).list(proof);
       return found.status==='signed-in'&&found.owner===owner&&!signal?.aborted?found.pending:null;
     },
   });
   return generic;
 };
 return Object.freeze({accountConversation,bindGenericStanding});
}
