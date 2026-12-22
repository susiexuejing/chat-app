const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const existing='/ceshi/api/auth/v1/chat-path/turn';
const allowed=new Set(['saved','check-saved','not-current','not-found']);
const status=(http,v)=>({http,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'},body:{status:v}});

// Intended only inside verified existing listener. Never initializes provider.
// Requests not naming this opt-in operation are passed to the old handler.
export function withPreviewOperation({enabled=false,environment,dispatchBase,resolveVerified,commit,shownPreview}={}){
 if(typeof dispatchBase!=='function')throw TypeError('existing handler required');
 return async function dispatch(req,verifiedIngress=false){
  if(req?.method!=='POST'||req.path!==existing||typeof req.rawBody!=='string'||
     Buffer.byteLength(req.rawBody,'utf8')>4096) return dispatchBase(req,verifiedIngress);
  let input;
  try{input=JSON.parse(req.rawBody);}catch{return dispatchBase(req,verifiedIngress);}
  const isShown=input?.operation==='preview-shown', isAccept=input?.operation==='accept-preview';
  if(!isShown&&!isAccept)return dispatchBase(req,verifiedIngress);
  if(isShown&&typeof shownPreview!=='function')return status(404,'not-found');
  if(enabled!==true||environment!=='DEV'||verifiedIngress!==true||typeof resolveVerified!=='function'||typeof commit!=='function')
   return status(404,'not-found');
  if(req.headers?.host!=='dev.douhaoyu.cn'||req.headers?.origin!=='https://dev.douhaoyu.cn'||
     (req.headers?.['sec-fetch-site']!==undefined&&req.headers['sec-fetch-site']!=='same-origin'))return status(403,'not-permitted');
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers?.['content-type']??'')||
     Object.keys(input).length!==4||!['conversation','previewId','replyId'].every(k=>Object.hasOwn(input,k)&&uuid.test(input[k]??'')))
   return status(400,'invalid-request');
  if(typeof req.headers?.cookie!=='string'||!req.headers.cookie||Buffer.byteLength(req.headers.cookie)>8192)
   return status(401,'login-required');
  if(req.signal?.aborted)return status(409,'not-current');
  try{
   const proof=await resolveVerified(req.headers.cookie,input.conversation);
   if(!proof)return status(401,'login-required');
   if(req.signal?.aborted)return status(409,'not-current');
   const choice={conversation:input.conversation,previewId:input.previewId,replyId:input.replyId};
   if(isShown)return (await shownPreview(proof,choice,req.signal))===true?status(200,'preview-shown'):status(409,'not-current');
   const r=await commit(proof,choice,req.signal);
   if(!allowed.has(r?.status))return status(503,'check-saved');
   return status(r.status==='not-current'?409:r.status==='not-found'?404:200,r.status);
  }catch{return isShown?status(503,'not-current'):status(503,'check-saved');}
 };
}
