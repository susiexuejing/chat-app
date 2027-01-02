// Compose only when actual DB permissions, owner experimental readiness and
// independent validators are supplied by the existing DEV runtime. No fallback
// validator, direct sender, automatic enrollment, or separate budget path.
import {createCognitionStorePg} from './cognitionStorePg.mjs';
import {createCognitionConversationTurn} from './cognitionConversationTurn.mjs';
import {createExperimentalOrchestrator} from './experimentalOrchestrator.mjs';
import {createChatHistoryPg} from '../chatHistoryPg.mjs';
import {buildVisibleProviderHistory} from '../visibleProviderHistory.mjs';
import {createDerivedShownReceipt} from './derivedShownReceipt.mjs';
export function makeRuntimeCognitionFactory({selectContext,validatePatch,validateResponse,validateControl,validateVisibleAndPatch,authorizeRetrieval,retrieveEvidence,onProviderReceipts,recordSynthetic,onDiagnostic=()=>{},derivedReceiptEnabled=false,onDerivedReceipt,validateExplicitControls}={}){
 if(![selectContext,validatePatch,validateResponse,validateControl,validateVisibleAndPatch,authorizeRetrieval,retrieveEvidence,onProviderReceipts].every(f=>typeof f==='function'))return undefined;
 return ({db,transaction,history,enrollment,resolveRegistry,context,book,sendPlan,getDraftTitle,now=Date.now})=>{
  if(!history||!enrollment||![transaction,resolveRegistry,sendPlan,now].every(f=>typeof f==='function'))return Object.freeze({ready:false});
  const scoped=(proof,conversation)=>resolveRegistry({...proof,conversation});
  const shownReceipt=createDerivedShownReceipt({enabled:derivedReceiptEnabled,environment:'DEV',transaction,authorize:enrollment.authorize,
   verifyShown:async(proof,conversation,logicalRequest)=>{const scope=await scoped(proof,conversation);return !!scope&&book.read(scope).some(x=>x.requestId===logicalRequest&&x.visibility==='shown');}});

  const store=createCognitionStorePg({transaction,authorize:enrollment.authorize,validatePatch,validateResponse,validateControl,validateExplicitControls,
   appendHistoryTx:(tx,a,c,p,proof)=>{
    const defaultTitle=typeof getDraftTitle==='function'?getDraftTitle({owner:a,thread:c,session:proof?.sessionDigest},c):null;
    return createChatHistoryPg({db:tx,transaction:f=>f(tx)}).append(a,c,{...p,...(defaultTitle?{defaultTitle}:{})});
   }});
  const verifyLiveScope=async(proof,turn)=>{
   const scope=await scoped(proof,turn.conversation_id);if(!scope)return false;
   return await enrollment.verifyPendingPlan(proof,scope,{owner:scope.owner,conversation_id:scope.thread,attempt_id:turn.attempt_id,state_revision:turn.base_revision,permission_epoch:turn.permission_epoch})===true;
  };
  const orchestrateBase=createExperimentalOrchestrator({enabled:true,environment:'DEV',verifyLiveScope,authorizeRetrieval,retrieveEvidence,validateVisibleAndPatch,recordSynthetic,now,
   sendApproved:async({proof,turn,provider_request_id,body,body_sha256,signal})=>{
    const scope=await scoped(proof,turn.conversation_id);if(!scope)return {choices:[]};
    return sendPlan({verifiedSession:proof,scope,provider_request_id,attempt_id:turn.attempt_id,state_revision:turn.base_revision,permission_epoch:turn.permission_epoch,body,body_sha256,signal});
   }});
  const aliases=new Map();const key=(s,r)=>JSON.stringify([s.owner,s.thread,s.session,r]);
  const bound=()=>{while(aliases.size>128)aliases.delete(aliases.keys().next().value);};
  const turnBase=createCognitionConversationTurn({enabled:true,environment:'DEV',store,resolveExperiment:enrollment.resolveExperiment,
    assembleContext:async({proof,conversation,logicalTurn,revision,controlKinds,text,variant,signal})=>{
     const scope=await scoped(proof,conversation);if(!scope||signal?.aborted)return null;
     const state=await store.read(proof,conversation);if(state.status!=='ready'||state.revision!==revision)return null;
     const recent=await context.readOwnedTurnContext(proof);if(!recent||recent.owner!==scope.owner||recent.thread!==scope.thread)return null;
     const history=buildVisibleProviderHistory(recent.rows,{owner:scope.owner,thread:scope.thread});
     const selected=variant==='A'?{context:null,initialEvidence:[],allowedRetrieval:[]}:await selectContext({proof,conversation,logicalTurn,revision,controlKinds,text,state,signal});
     if(!selected||signal?.aborted)return null;
     return {...selected,history};
    },
    orchestrate:async(args)=>{
     const experiment=await enrollment.resolveExperiment(args.proof,args.proof.conversation);if(!experiment)return {status:'denied',receipts:[]};
     return orchestrateBase({...args,turn:{...args.turn,conversation_id:args.proof.conversation,permission_epoch:experiment.epoch}});
    },
    onProviderReceipts,onDiagnostic,onCommitted:async({proof,conversation,requestId,logicalRequestId,userText,reply})=>{
      const scope=await scoped(proof,conversation);if(!scope)return;
      const prior=book.read(scope).find(x=>x.requestId===logicalRequestId);
      if(!prior&&book.latestCompleted(scope)!==logicalRequestId)book.stage(scope,{requestId:logicalRequestId,userText,reply,captureConfirmed:false,verdict:'complete-visible'});
      aliases.set(key(scope,requestId),logicalRequestId);bound();
    },now});
  return Object.freeze({ready:true,derivedReceiptRecoveryReady:derivedReceiptEnabled===true,resolveExperiment:enrollment.resolveExperiment,turn:turnBase,
   async acknowledgeShown(proof,requestId,signal){
    if(signal?.aborted)return null;
    const scope=await resolveRegistry(proof);if(!scope)return null;
    let logical=aliases.get(key(scope,requestId));
    if(!logical&&derivedReceiptEnabled===true&&book.previous(scope)?.requestId===requestId){
     // Restored persisted latest turn; this path is invoked only by explicit
     // shown operation and rechecks the current experiment and DB commit.
     const row=await store.readTurn(proof,scope.thread,requestId);
     if(row.status==='ready'&&row.turn_status==='committed')logical=requestId;
    }
    if(!logical)return null;
    const shown=book.acknowledge(scope,logical);
    // Record only after browser acknowledgement, not on the reply hot path.
    // Separate derived failure never changes the original chat acknowledgement.
    if(shown&&derivedReceiptEnabled===true){
     const receipt=await shownReceipt.record(proof,scope.thread,logical);
     if(receipt.status==='recorded'&&typeof onDerivedReceipt==='function')void Promise.resolve().then(()=>onDerivedReceipt(proof,{turn_id:receipt.turn_id,conversation_id:receipt.conversation_id})).catch(()=>{});
    }
    return shown; // no legacy preview or model-triggered write
   }});
 };
}
