import {makeStandingPreviewLifecycle} from './standing-preview-lifecycle.mjs';
import {createStandingFactCorrectionHook} from './standing-fact-correction-hook.mjs';
import {makeStandingPendingWriter} from './standing-pending-writer.mjs';
import {composeStandingPreviewIngress} from './standing-preview-ingress.mjs';
import {withStandingPendingRead} from './standing-pending-list.mjs';
import {transactionalPendingEdit} from './pending-edit-pg.mjs';
import {wrapPendingMutations} from './pending-mutations.mjs';

// Existing account auth, fixture DB and persisted budget owner are dependencies,
// not environment globals. This module opens no listener or external connection.
export async function createStandingGenericPathService({
 enabled=false,environment,verifyStorage,transaction,dispatchStanding,baseStore,bindStore,
 resolveThread,resolveRequestProof,resolveReadIdentity,currentComplete,currentShown,listOwnedPending,newId,now=Date.now,
}={}){
 if(typeof dispatchStanding!=='function'||!baseStore)throw TypeError('existing standing service required');
 const closed={ready:false,dispatch:dispatchStanding,store:baseStore,replyHooks:{}};
 if(enabled!==true||environment!=='DEV'||
   ![verifyStorage,transaction,bindStore,resolveThread,resolveRequestProof,resolveReadIdentity,currentComplete,currentShown,listOwnedPending,newId,now]
    .every(f=>typeof f==='function'))return closed;
 try{if(await verifyStorage()!==true)return closed;}catch{return closed;}
 const opts={enabled:true,environment,transaction,now};
 const fact=createStandingFactCorrectionHook({...opts,resolveScope:resolveThread,currentShown});
 const write=makeStandingPendingWriter({...opts,resolveCurrent:resolveThread});
 const life=makeStandingPreviewLifecycle({...opts,resolve:resolveThread,currentComplete,currentShown,newId,
   write:async(proof,scope,card,signal)=>{
    const result=await write(proof,scope,card,signal);
    if(!signal?.aborted&&result.status==='saved')fact.remember(scope,card.anchor,result);
    return result;
   }});
 const store=wrapPendingMutations({enabled:true,base:baseStore,withVerifiedPath:transactionalPendingEdit({transaction})});
 let dispatchWithStore;
 try{dispatchWithStore=await bindStore(store);}catch{return closed;}
 if(typeof dispatchWithStore!=='function')return closed;
 const ingress=await composeStandingPreviewIngress({...opts,dispatchStanding:dispatchWithStore,verifyStorage:async()=>true,
   resolveVerified:resolveRequestProof,commit:life.acceptPreview,shownPreview:life.shownPreview,offerPreview:()=>null});
 const dispatch=withStandingPendingRead({...opts,dispatchStanding:ingress.dispatch,
   resolveCurrent:resolveReadIdentity,listOwnedPending});
 return {ready:true,dispatch,store,replyHooks:{
  async onCompleted(proof,scope,result,input,previous,signal){
   life.beginTurn(scope);
   if(input?.consent!==true)return result;
   const current={...scope,active:true,source:'user',id:result.requestId,text:input.text};
   const prior=previous?.visibility==='shown'&&previous.captureConfirmed===true?
    {...scope,source:'user',shown:true,id:previous.requestId,text:previous.userText}:null;
   return life.decorate(proof,result,current,prior,signal);
  },
  afterShown:fact.afterShown,
 }, reset:(scope)=>{life.beginTurn(scope);fact.reset(scope);}};
}
