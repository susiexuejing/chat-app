const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function createDevThreadRegistry({newId,now=Date.now,ttlMs=15*60000,capacity=32,retainPreviousMs=0}={}){
 if(typeof newId!=='function'||typeof now!=='function'||!Number.isSafeInteger(ttlMs)||ttlMs<1||
    !Number.isSafeInteger(retainPreviousMs)||retainPreviousMs<0||retainPreviousMs>60000||!Number.isSafeInteger(capacity)||capacity<1||capacity>64)throw TypeError('bounded registry');
 const rows=new Map();
 const valid=a=>['owner','session'].every(k=>typeof a?.[k]==='string'&&a[k].length>0&&a[k].length<=128);
 const slot=(a,id)=>JSON.stringify([a.owner,a.session,id]);
 const own=(a,b)=>valid(a)&&b?.owner===a.owner&&b?.session===a.session;
 function instant(){
   const t=now();if(!Number.isSafeInteger(t)||t<0)return null;
   for(const [id,row] of rows)if(row.issued>t||row.until<=t)rows.delete(id);
   return t;
 }
 return Object.freeze({
  begin(verified,previous){
   const t=instant();
   if(t===null||!valid(verified))return null;
   if(previous!==undefined&&(!uuid.test(previous)||!own(verified,rows.get(slot(verified,previous)))))return null;
   // Keep an old admitted scope briefly on the durable history path, even if
   // a new-start packet overtook the old send before its server work began.
   const retained=previous!==undefined&&retainPreviousMs>0;
   if((previous===undefined||retained)&&rows.size>=capacity)return null;
   const i=newId();
   if(typeof i!=='string'||!uuid.test(i)||[...rows.values()].some(r=>r.thread===i))return null;
   if(previous!==undefined) {
     const key=slot(verified,previous);
     if(retained)rows.get(key).until=t+retainPreviousMs;
     else rows.delete(key);
   }
   rows.set(slot(verified,i),{thread:i,owner:verified.owner,session:verified.session,issued:t,until:t+ttlMs});
   return i;
  },
  // Call only after a live authenticated history read proved the account owns this ID.
  resume(verified,i){
   const t=instant();
   if(t===null||!valid(verified)||!uuid.test(i))return null;
   const k=slot(verified,i);
   if((!rows.has(k)&&rows.size>=capacity)||[...rows.values()].some(r=>r.thread===i&&r.owner!==verified.owner))return null;
   rows.set(k,{thread:i,owner:verified.owner,session:verified.session,issued:t,until:t+ttlMs});
   return i;
  },
  draftTitle(verified,i) {
   if(!valid(verified)||instant()===null)return null;
   return rows.get(slot(verified,i))?.draftTitle??null;
  },
  renameDraft(verified,i,title) {
   if(!valid(verified)||instant()===null||typeof title!=='string'||!title.trim()||Array.from(title.trim()).length>80||
      /[\u0000-\u001F\u007F]/u.test(title))return null;
   const row=rows.get(slot(verified,i));
   if(!row)return null;
   row.draftTitle=title.trim();
   return row.draftTitle;
  },
  resolve(verified,i){
   if(instant()===null||!valid(verified)||typeof i!=='string'||!uuid.test(i)||!own(verified,rows.get(slot(verified,i))))return null;
   return Object.freeze({owner:verified.owner,session:verified.session,thread:i});
  },
  end(verified,i){if(instant()===null||!valid(verified)||!own(verified,rows.get(slot(verified,i))))return false;return rows.delete(slot(verified,i));}
 });
}