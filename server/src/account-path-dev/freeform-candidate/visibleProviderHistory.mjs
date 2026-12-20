// Server-only projection: rows come from a bounded repository read, and owner
// and thread come from the verified current session, never the request body.
const clean=(v,limit)=>typeof v==='string' && v.trim() && Array.from(v).length<=limit
  && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(v);
export function buildVisibleProviderHistory(rows,{owner,thread}={}) {
  if(!Array.isArray(rows)||rows.length>24||!clean(owner,128)||!clean(thread,128))return [];
  const turns=rows.filter(row=>row?.owner===owner&&row?.thread===thread&&
    row.visibility==='shown'&&row.verdict==='complete-visible'&&
    clean(row.userText,1200)&&clean(row.reply,900)).slice(-6);
  return turns.flatMap(row=>[
    {role:'user',content:row.userText},
    {role:'assistant',content:row.reply}
  ]);
}
