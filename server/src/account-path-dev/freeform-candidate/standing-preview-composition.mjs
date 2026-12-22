import {withPreviewOperation} from './preview-operation.mjs';
import {withPreviewEnvelope} from './preview-envelope.mjs';

// Local composition boundary; the actual DEV listener must supply these
// dependencies from the same verified account runtime.
export async function prepareStandingPreview({
 enabled=false, environment, dispatchBase, verifyStorage, resolveVerified,
 commit, shownPreview, offerPreview,
}={}) {
 if(typeof dispatchBase!=='function')throw TypeError('existing handler required');
 let ready=false;
 if(enabled===true&&environment==='DEV'&&
    [verifyStorage,resolveVerified,commit,shownPreview,offerPreview].every(fn=>typeof fn==='function')){
  try{ready=(await verifyStorage())===true;}catch{}
 }
 const dispatch=withPreviewOperation({enabled:ready,environment,dispatchBase,resolveVerified,commit,shownPreview});
 async function decorate(completion,scope){
  if(!ready||completion?.status!=='complete'||scope?.capture!==true||scope?.active!==true)return completion;
  try{return withPreviewEnvelope({enabled:true,completion,scope,offer:await offerPreview(completion,scope)});}
  catch{return completion;}
 }
 return {ready,dispatch,decorate};
}
