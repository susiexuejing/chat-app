// Optional display metadata is not assistant reply text. Downstream history
// should continue using the established scope-filtered visible-turn projection.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const short=(v,n)=>typeof v==='string'&&v.trim()&&Array.from(v).length<=n&&
 !/[<>@\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);
export function withPreviewEnvelope({enabled=false,completion,scope,offer}={}){
 if(enabled!==true||completion?.status!=='complete'||scope?.capture!==true||scope?.active!==true||
  offer?.owner!==scope.owner||offer?.session!==scope.session||offer?.thread!==scope.thread||
  offer?.replyId!==completion.requestId||!uuid.test(offer?.previewId??'')||
  !uuid.test(offer?.replyId??'')||!uuid.test(offer?.thread??'')||
  !short(offer.event,72)||!short(offer.reaction,68)||offer.status!=='unsaved')return completion;
 return {...completion,pathPreview:Object.freeze({previewId:offer.previewId,replyId:offer.replyId,
  conversation:offer.thread,event:offer.event,reaction:offer.reaction,status:'unsaved'})};
}
