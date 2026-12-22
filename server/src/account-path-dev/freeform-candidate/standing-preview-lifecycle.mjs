import {selectLatestGroundedExperience} from './grounded-experience-spans.mjs';
import {previewReceipts} from './preview-receipts.mjs';
import {withPreviewEnvelope} from './preview-envelope.mjs';
import {makePreviewCommit} from './commit-preview.mjs';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const same=(a,b)=>a?.active===true&&b?.active===true&&a.capture===true&&b.capture===true&&
 ['owner','session','thread'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k]);

// The existing reply registry, not browser-supplied data or provider prose,
// establishes the latest complete and latest displayed reply separately.
export function makeStandingPreviewLifecycle({enabled=false,environment,newId,now=Date.now,
 resolve,currentComplete,currentShown,write}={}){
 const live=enabled===true&&environment==='DEV'&&[newId,now,resolve,currentComplete,currentShown,write].every(x=>typeof x==='function');
 const receipts=previewReceipts({now});
 return {
  beginTurn(scope){if(live)receipts.invalidate(scope);},
  async decorate(proof,completion,current,previous,signal){
   if(!live||signal?.aborted||completion?.status!=='complete'||!uuid.test(completion.requestId??''))return completion;
   try{
    const scope=await resolve(proof);
    if(!same(scope,scope)||!uuid.test(scope.thread)||completion.requestId!==await currentComplete(proof)||signal?.aborted)return completion;
    const found=selectLatestGroundedExperience({scope,current,previous});
    if(!found||!uuid.test(found.sourceId)||!same(scope,await resolve(proof))||signal?.aborted||
       completion.requestId!==await currentComplete(proof)||signal?.aborted)return completion;
    const id=newId();
    if(!uuid.test(id??''))return completion;
    const offer={...scope,previewId:id,replyId:completion.requestId,anchor:found.sourceId,
      event:found.event,reaction:found.reaction,status:'unsaved'};
    if(!receipts.stage(scope,completion.requestId,offer))return completion;
    return withPreviewEnvelope({enabled:true,completion,scope,offer});
   }catch{return completion;}
  },
  async shownPreview(proof,selection,signal){
   if(!live||signal?.aborted)return false;
   const scope=await resolve(proof);
   const latest=await currentComplete(proof);
   return !signal?.aborted&&same(scope,await resolve(proof))&&!signal?.aborted&&
     latest===await currentComplete(proof)&&!signal?.aborted&&receipts.markExactShown(scope,selection,latest);
  },
  acceptPreview:makePreviewCommit({enabled:live,environment,resolve,currentShown,receipts,write}),
 };
}
