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
import {bindAccountHistoryBoundary} from './accountHistoryBoundary.mjs';
import {makeCognitionEnrollGate} from './cognition-v02/cognitionEnrollment.mjs';

const same=(a,b)=> Boolean(a&&b&&a.owner===b.owner&&a.thread===b.thread&&a.session===b.session);

// DEV composition only. The existing app must supply the sole budget-owning
// sender; there is intentionally no fallback sender, key, listener or ledger.
export function composeGenericAccountConversation({
 enabled=false,environment,db,transaction,verifyStorage,sendWithSharedBudget,connectBudgetHandoff,history,onUsage=()=>{},now=Date.now,enableCognition=false,cognitionFactory,
}={}){
 if(enabled!==true||environment!=='DEV'||typeof db?.query!=='function'||
    ![transaction,verifyStorage,onUsage,now].every(f=>typeof f==='function')||
    (typeof sendWithSharedBudget==='function')===(typeof connectBudgetHandoff==='function'))return undefined;
 const inFlight=new Set();
 const flightKey=(owner,thread)=>JSON.stringify([owner,thread]);
 const registry=createDevThreadRegistry({newId:randomUUID,now,retainPreviousMs:history?30000:0});
 const admission=(target=db)=>resolveAdmittedAccount({enabled:true,environment,db:target});
 const resolveAccount=async (proof,target=db)=>{
   const admitted=await admission(target)(proof);
   return admitted?{owner:admitted.id,session:proof.sessionDigest}:null;
 };
 const resolveRegistry=async(proof,target=db)=>{
   const account=await resolveAccount(proof,target);
   return account?registry.resolve(account,proof.conversation):null;
 };
 const enrollment=enableCognition===true&&history&&typeof cognitionFactory==='function'?makeCognitionEnrollGate({
   enabled:true,environment,resolveRegistry:(account,conversation)=>registry.resolve(account,conversation),transaction
 }):undefined;
 const sender=typeof connectBudgetHandoff==='function'?connectBudgetHandoff({resolveScope:resolveRegistry,
   ...(enrollment?{verifyRuntimePlan:enrollment.verifyPendingPlan}:{})}):sendWithSharedBudget;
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
 const book=createAccountVisibleTurnBook({now});
 const context=bindVisibleAccountContext({resolveScope:resolveRegistry,book,previewHooks:{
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
 const cognition=enrollment&&typeof sender.sendCognitionPlan==='function'?cognitionFactory({
   db,transaction,history,enrollment,resolveRegistry,context,book,sendPlan:sender.sendCognitionPlan,getDraftTitle:(scope,thread)=>registry.draftTitle(scope,thread),now
 }):undefined;
 const cognitionReady=cognition?.ready===true&&typeof cognition.turn==='function'&&typeof cognition.resolveExperiment==='function';
 const contract=async(verified,conversation)=>cognitionReady&&(await cognition.resolveExperiment(flatten(verified,conversation),conversation))?'cognition-v02':null;
 const conversationTurn=createAccountConversationBoundary({enabled:true,registry,resolveAccount,enableCognitionRetry:cognitionReady,resolveCognitionContract:contract,
   async turn(p,input,signal){
     const proof=flatten(p.verified,p.conversation);
     if(cognitionReady&&await cognition.resolveExperiment(proof,p.conversation)){
       // This branch owns new logical turns and history projection; never fall back
       // to ordinary provider on a failed experimental request.
       return cognition.turn(proof,p.conversation,input,signal);
     }
     if(input.retryOfRequestId!==undefined)return {status:'invalid-request'};
     if(!history)return turn(proof,input,signal);
     const original=await resolveRegistry(proof);
     if(!original||signal?.aborted)return {status:'cancelled'};
     const key=flightKey(original.owner,original.thread);
     if(inFlight.has(key))return {status:'not-current'};
     inFlight.add(key);
     try{
       const result=await turn(proof,input,signal);
       if(result.status!=='complete')return result;
       const scope=await resolveRegistry(proof);
       if(!same(scope,original)||signal?.aborted)return {status:'cancelled'};
       try{
         const defaultTitle=registry.draftTitle(original,original.thread);
         const stored=await history.append(original.owner,original.thread,{
           requestId:result.requestId,userText:input.text,assistantText:result.reply,...(defaultTitle?{defaultTitle}:{}),
         });
         if(stored.status==='stored')return result;
       }catch{/* no repeat provider call when storage fails */}
       return {...result,historyStatus:'not-saved'};
     }finally{inFlight.delete(key);}
   },
   acknowledge:async(p,id,signal)=>{const proof=flatten(p.verified,p.conversation);if(cognitionReady&&typeof cognition.acknowledgeShown==='function'){const shown=await cognition.acknowledgeShown(proof,id,signal);if(shown!==null)return shown===true;}return context.acknowledgeShown(proof,id,signal);},
 });
 const accountConversation=bindAccountHistoryBoundary({delegate:conversationTurn,history,resolveAccount,
   async renameDraft(verified,account,thread,title,signal){
     if(signal?.aborted)return {status:'cancelled'};
     const live=await resolveAccount(verified);
     if(signal?.aborted)return {status:'cancelled'};
     if(live?.owner!==account.owner||live?.session!==account.session)return {status:'login-required'};
     if(inFlight.has(flightKey(live.owner,thread)))return {status:'not-current'};
     const name=registry.renameDraft(live,thread,title);
     return name?{status:'renamed',conversation:thread,title:name}:{status:'not-current'};
   },
   async resume(verified,account,thread,through,signal){
     if(typeof history?.recent!=='function')return {status:'not-found'};
     const prior=await history.recent(account.owner,thread);
     if(signal?.aborted)return {status:'cancelled'};
     if(prior.status!=='ready')return {status:prior.status};
     if(prior.rows.at(-1)?.requestId!==through)return {status:'not-current'};
     const live=await resolveAccount(verified);
     if(signal?.aborted)return {status:'cancelled'};
     if(live?.owner!==account.owner||live?.session!==account.session)return {status:'login-required'};
     if(inFlight.has(flightKey(live.owner,thread)))return {status:'not-current'};
     if(!registry.resume(live,thread))return {status:'try-again'};
     const scope=registry.resolve(live,thread);
     if(!scope||!book.restore(scope,prior.rows))return {status:'try-again'};
     const cognitionContract=await contract(verified,thread)==='cognition-v02';
     return {status:'ready',conversation:thread,...(cognitionContract?{cognitionContract:'cognition-v02',...(cognition.derivedReceiptRecoveryReady===true?{derivedReceiptContract:'shown-recovery-v1'}:{})}:{})};
   },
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
 return Object.freeze({accountConversation,bindGenericStanding,cognitionReady});
}
