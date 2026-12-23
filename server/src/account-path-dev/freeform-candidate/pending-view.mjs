// Prototype read model. Rows must be fetched by their server-established owner.
// Pending experiences intentionally have no pattern label or automatic grouping.
const valid=(value,max)=>typeof value==='string'&&value.trim()&&Array.from(value).length<=max&&
 !/[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
export function combinePendingView({enabled=false,owner,legacy,pending=[]}={}){
 if(enabled!==true||legacy?.status!=='signed-in'||typeof owner!=='string'||!owner||
    !Array.isArray(legacy.records)||!Array.isArray(pending))return legacy;
 const taken=new Set(legacy.records.map(r=>r?.id)); const observations=[];
 for(const r of pending.slice(0,25)){
   if(r?.owner!==owner||r.state!=='pending'||
     typeof r.id!=='string'||!r.id||taken.has(r.id)||!Number.isSafeInteger(r.revision)||r.revision<1||
     !valid(r.event,120)||!valid(r.reaction,68))continue;
   taken.add(r.id);
   observations.push(Object.freeze({id:r.id,state:'pending',
     summary:Object.freeze({event:r.event.trim(),response:r.reaction.trim(),followThrough:null}),
     note:typeof r.note==='string'&&Array.from(r.note).length<=500?r.note:null,revision:r.revision,
     ...(r.unlinked===true?{unlinked:true}:{})}));
 }
 // New clients show this group on existing path page; old readers of records
 // keep their exact legacy rows and do not mistake observations for a pattern.
 return {...legacy,pendingRecords:observations};
}

// Keep entire JSON rows within the existing response allowance; prioritize the
// exact legacy response when optional pending records do not fit.
export function boundedPendingResponse({legacy,response,maxBytes=7900}={}){
 if(response===legacy||!Array.isArray(response?.pendingRecords)||!Number.isSafeInteger(maxBytes)||
   maxBytes<1||maxBytes>7900)return legacy;
 const fits=body=>Buffer.byteLength(JSON.stringify(body),'utf8')<=maxBytes;
 if(fits(response))return response;
 const prefix={...legacy,pendingPartial:true,pendingRecords:[]};
 if(!fits(prefix))return legacy;
 for(const row of response.pendingRecords){
  if(!fits({...prefix,pendingRecords:[...prefix.pendingRecords,row]}))break;
  prefix.pendingRecords.push(row);
 }
 return prefix;
}
