import {Buffer} from 'node:buffer';

const schema='ef_quiz_account_dev';
const threads=schema+'.chat_history_thread',turns=schema+'.chat_history_turn';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const decimal=/^[1-9][0-9]{0,18}$/;
const iso=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const reply=(status)=>({status});
const isId=v=>typeof v==='string'&&uuid.test(v);
const text=(value,max)=>typeof value==='string'&&value.trim()&&Array.from(value).length<=max&&
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value);
const timestamp="to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";

// Use only text already persisted for this owner; do not make a model request.
export function firstConversationTitle(message){
  const normalized=message.replace(/[\u0000-\u001F\u007F]/gu,' ').replace(/\s+/gu,' ').trim();
  const firstClause=normalized.split(/[。！？!?；;，、,\n]+/u).map(part=>part.trim()).find(part=>/[\p{L}\p{N}\p{S}]/u.test(part));
  const letters=Array.from(firstClause||normalized);
  if(!letters.some(char=>/[\p{L}\p{N}\p{S}]/u.test(char)))return '聊天记录';
  return letters.length>24?`${letters.slice(0,23).join('').trimEnd()}…`:letters.join('');
}

function pack(body,rows,cursorFor){
  const selected=[];
  for(const row of rows) {
    const result={...body,items:[...selected,row],next:cursorFor(row)};
    if(Buffer.byteLength(JSON.stringify(result))>7800)break;
    selected.push(row);
  }
  if(rows.length&&!selected.length)return reply('try-again');
  return {...body,items:selected,next:selected.length<rows.length||rows.length===21?cursorFor(selected.at(-1)):null};
}

// Only application-owned, verified IDs cross this interface. The browser does
// not supply an owner ID. Read-only operations do not issue an empty thread.
export function createChatHistoryPg({db,transaction}={}){
 if(typeof db?.query!=='function'||typeof transaction!=='function')throw TypeError('missing history dependencies');
 return Object.freeze({
   async append(owner,conversation,{requestId,userText,assistantText,defaultTitle}={}){
     if(![owner,conversation,requestId].every(isId)||!text(userText,1200)||!text(assistantText,900)||(defaultTitle!==undefined&&!text(defaultTitle,80)))
       return reply('invalid-request');
     // ON CONFLICT leaves existing titles (including manually named drafts) untouched.
     const title=defaultTitle===undefined?firstConversationTitle(userText):defaultTitle.trim();
     return transaction(async tx=>{
       await tx.query(`INSERT INTO ${threads}(id,account_id,title) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING`,[conversation,owner,title]);
       const owned=await tx.query(`SELECT 1 FROM ${threads} WHERE id=$1 AND account_id=$2 FOR UPDATE`,[conversation,owner]);
       if(owned.rows.length!==1)return reply('not-current');
       const inserted=await tx.query(`INSERT INTO ${turns}(conversation_id,account_id,request_id,user_text,assistant_text)
           VALUES($1,$2,$3,$4,$5) ON CONFLICT(conversation_id,request_id) DO NOTHING RETURNING request_id`,
         [conversation,owner,requestId,userText,assistantText]);
       if(inserted.rows.length===1){
         await tx.query(`UPDATE ${threads} SET updated_at=clock_timestamp() WHERE id=$1 AND account_id=$2`,[conversation,owner]);
         return reply('stored');
       }
       const previous=await tx.query(`SELECT 1 FROM ${turns} WHERE conversation_id=$1 AND account_id=$2 AND request_id=$3
         AND user_text=$4 AND assistant_text=$5`,[conversation,owner,requestId,userText,assistantText]);
       return reply(previous.rows.length===1?'stored':'not-current');
     });
   },
   async list(owner,before=null){
     if(!isId(owner)||before!==null&&(!isId(before?.id)||typeof before?.updatedAt!=='string'||!iso.test(before.updatedAt)))
       return reply('invalid-request');
     const {rows}=await db.query(`SELECT id AS conversation,title,${timestamp} AS "updatedAt"
        FROM ${threads} WHERE account_id=$1 AND ($2::text IS NULL OR (updated_at,id)<($2::timestamptz,$3::uuid))
        ORDER BY updated_at DESC,id DESC LIMIT 21`,[owner,before?.updatedAt??null,before?.id??null]);
     return pack({status:'history'},rows,row=>({id:row.conversation,updatedAt:row.updatedAt}));
   },
   async read(owner,conversation,after=null){
     if(![owner,conversation].every(isId)||after!==null&&(typeof after!=='string'||!decimal.test(after)||BigInt(after)>9223372036854775807n))
       return reply('invalid-request');
     // One snapshot: a rename cannot race the ownership/read check.
     // Physical positions are increasing; return each whole message, allowing
     // pagination under the private listener's response cap even for long text.
     const {rows}=await db.query(`SELECT t.title,p.role,p.content,p.position::text,p.request_id AS "requestId"
        FROM ${threads} AS t LEFT JOIN LATERAL (
          SELECT m.role,m.content,m.position,r.request_id
          FROM ${turns} AS r CROSS JOIN LATERAL (VALUES
            ('user',r.user_text,r.position*2),('assistant',r.assistant_text,r.position*2+1)
          ) AS m(role,content,position)
          WHERE r.conversation_id=t.id AND r.account_id=t.account_id AND ($3::bigint IS NULL OR m.position>$3::bigint)
          ORDER BY m.position LIMIT 21
        ) AS p ON true WHERE t.id=$2 AND t.account_id=$1 ORDER BY p.position`,[owner,conversation,after]);
     if(!rows.length)return reply('not-current');
     return pack({status:'transcript',conversation,title:rows[0].title},
       rows.filter(row=>row.role!==null).map(({title,...row})=>row),row=>row.position);
   },
   async recent(owner,conversation){
     if(![owner,conversation].every(isId))return reply('invalid-request');
     const {rows}=await db.query(`SELECT t.title,p.user_text AS "userText",p.assistant_text AS reply,p.request_id AS "requestId"
        FROM ${threads} AS t LEFT JOIN LATERAL (
          SELECT r.position,r.user_text,r.assistant_text,r.request_id
          FROM ${turns} AS r WHERE r.conversation_id=t.id AND r.account_id=t.account_id
          ORDER BY r.position DESC LIMIT 5
        ) AS p ON true WHERE t.id=$2 AND t.account_id=$1 ORDER BY p.position`,[owner,conversation]);
     return rows.length?{status:'ready',rows:rows.filter(row=>row.requestId!==null).map(({title,...row})=>row)}:reply('not-current');
   },
   async rename(owner,conversation,title){
     if(![owner,conversation].every(isId)||!text(title,80))return reply('invalid-request');
     const value=title.trim();
     const {rows}=await db.query(`UPDATE ${threads} SET title=$3 WHERE id=$2 AND account_id=$1 RETURNING title`,[owner,conversation,value]);
     return rows.length===1?{status:'renamed',conversation,title:rows[0].title}:reply('not-current');
   },
 });
}
