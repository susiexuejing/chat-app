// Internal side-effect-free preview registry. At most one per current scope;
// a store write requires additional server-side consent and SQL revalidation.
const isReceiptLabel=(v)=>typeof v==='string'&&/^[a-z0-9-]{1,128}$/iu.test(v);
const scopeKey=s=>s?.active===true&&s.capture===true&&[s.owner,s.session,s.thread].every(isReceiptLabel)
  ?JSON.stringify([s.owner,s.session,s.thread]):null;
const short=(v,max)=>typeof v==='string'&&v.trim()&&Array.from(v).length<=max&&!/[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);
export function previewReceipts({now=Date.now}={}){
 const rows=new Map();
 const ttlMs=120000;
 const clean=()=>{
   const t=now();if(!Number.isSafeInteger(t)||t<0)return undefined;
   for(const [k,r] of rows)if(t<r.at||t-r.at>=ttlMs)rows.delete(k);
   return t;
 };
 return Object.freeze({
  stage(scope,replyId,card){
   const k=scopeKey(scope), t=clean();
   if(!k||t===undefined||!isReceiptLabel(replyId)||!isReceiptLabel(card?.previewId)||!isReceiptLabel(card.anchor)||
      card.status!=='unsaved'||!short(card.event,72)||!short(card.reaction,68)||
      (!rows.has(k)&&rows.size>=32))return false;
   const previous=rows.get(k);
   if(previous&&(previous.previewId===card.previewId||previous.replyId===replyId))return false;
   rows.set(k,{replyId,previewId:card.previewId,anchor:card.anchor,
      event:card.event,reaction:card.reaction,at:t,shown:false});return true;
  },
  markShown(scope,replyId){
   if(clean()===undefined)return false;
   const r=rows.get(scopeKey(scope));
   if(!r||r.replyId!==replyId)return false;
   r.shown=true;return true;
  },
  markExactShown(scope,selection,currentReplyId){
   if(clean()===undefined||!selection||Object.keys(selection).length!==3||
     !['previewId','replyId','conversation'].every(k=>Object.hasOwn(selection,k)&&isReceiptLabel(selection[k]))||
     selection.conversation!==scope?.thread||selection.replyId!==currentReplyId)return false;
   const r=rows.get(scopeKey(scope));
   if(!r||r.previewId!==selection.previewId||r.replyId!==selection.replyId)return false;
   r.shown=true;return true;
  },
  take(scope,selection,currentReplyId){
   if(clean()===undefined||!selection||Object.keys(selection).length!==3||
      !['previewId','replyId','conversation'].every(x=>Object.hasOwn(selection,x)&&isReceiptLabel(selection[x]))||
      selection.conversation!==scope?.thread||selection.replyId!==currentReplyId)return null;
   const k=scopeKey(scope), r=rows.get(k);
   if(!r||!r.shown||r.previewId!==selection.previewId||r.replyId!==selection.replyId)return null;
   rows.delete(k);
   return Object.freeze({previewId:r.previewId,replyId:r.replyId,anchor:r.anchor,event:r.event,reaction:r.reaction});
  },
  invalidate(scope){const k=scopeKey({...scope,capture:true,active:true});return k?rows.delete(k):false;},
 });
}
