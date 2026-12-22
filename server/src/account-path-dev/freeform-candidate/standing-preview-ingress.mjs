import {prepareStandingPreview} from './standing-preview-composition.mjs';

// Map the exact existing listener URL to the portable preview wrapper.
export async function composeStandingPreviewIngress({
 dispatchStanding, enabled=false, environment, verifyStorage, resolveVerified, commit,
 shownPreview, offerPreview,
}={}){
 if(typeof dispatchStanding!=='function')throw TypeError('standing dispatcher required');
 const preview=await prepareStandingPreview({enabled,environment,verifyStorage,resolveVerified,commit,shownPreview,offerPreview,
  dispatchBase:(req,trusted)=>dispatchStanding(req?.standingOriginal,trusted)});
 return {ready:preview.ready,decorate:preview.decorate,
  dispatch:(req,trusted=false)=>{
   if(req?.url!=='/ceshi/api/auth/v1/chat-path/turn')return dispatchStanding(req,trusted);
   const {method,url,headers,rawBody,signal}=req;
   return preview.dispatch({method,path:url,headers,rawBody,signal,standingOriginal:req},trusted);
 }};
}
