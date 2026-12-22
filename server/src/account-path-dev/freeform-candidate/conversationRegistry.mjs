const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function createDevThreadRegistry({newId,now=Date.now,ttlMs=15*60000,capacity=32}={}){
 if(typeof newId!=='function'||typeof now!=='function'||!Number.isSafeInteger(ttlMs)||ttlMs<1||
    !Number.isSafeInteger(capacity)||capacity<1||capacity>64)throw TypeError('bounded registry');
 const rows=new Map();
 const valid=a=>['owner','session'].every(k=>typeof a?.[k]==='string'&&a[k].length>0&&a[k].length<=128);
 const own=(a,b)=>valid(a)&&b?.owner===a.owner&&b?.session===a.session;
 function instant(){
   const t=now();if(!Number.isSafeInteger(t)||t<0)return null;
   for(const [id,row] of rows)if(row.issued>t||row.until<=t)rows.delete(id);
   return t;
 }
 return Object.freeze({
  begin(verified,previous){
   const t=instant();
   if(t===null||!valid(verified)||(previous!==undefined&&(!uuid.test(previous)||!own(verified,rows.get(previous))))||
      (previous===undefined&&rows.size>=capacity))return null;
   const i=newId();
   if(typeof i!=='string'||!uuid.test(i)||rows.has(i))return null;
   if(previous!==undefined)rows.delete(previous);
   rows.set(i,{owner:verified.owner,session:verified.session,issued:t,until:t+ttlMs});
   return i;
  },
  resolve(verified,i){
   if(instant()===null||typeof i!=='string'||!uuid.test(i)||!own(verified,rows.get(i)))return null;
   return Object.freeze({owner:verified.owner,session:verified.session,thread:i});
  },
  end(verified,i){if(instant()===null||!own(verified,rows.get(i)))return false;return rows.delete(i);}
 });
}