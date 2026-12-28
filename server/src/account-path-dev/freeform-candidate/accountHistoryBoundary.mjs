const shapes={latest:[],list:['before'],read:['conversation','after'],rename:['conversation','title'],resume:['conversation','through']};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function bindAccountHistoryBoundary({delegate,history,resolveAccount,resume,renameDraft}={}){
 if(typeof delegate!=='function'||typeof resolveAccount!=='function')throw TypeError('missing account boundary');
 if(!history)return delegate;
 return async(verified,operation,input,signal)=>{
   if(!Object.hasOwn(shapes,operation))return delegate(verified,operation,input,signal);
   if(signal?.aborted)return {status:'cancelled'};
   if(!exact(input,shapes[operation]))return {status:'invalid-request'};
   if(operation==='list'&&input.before!==null&&!exact(input.before,['id','updatedAt']))return {status:'invalid-request'};
   const account=await resolveAccount(verified);
   if(signal?.aborted)return {status:'cancelled'};
   if(!account)return {status:'login-required'};
   if(operation==='latest'){
     const latest=await history.list(account.owner);
     return latest.status==='history'?{status:'latest',thread:latest.items[0]??null}:latest;
   }
   if(operation==='list')return history.list(account.owner,input.before);
   if(operation==='read')return history.read(account.owner,input.conversation,input.after);
   if(operation==='resume')return typeof resume==='function'?resume(verified,account,input.conversation,input.through,signal):{status:'not-found'};
   const stored=await history.rename(account.owner,input.conversation,input.title);
   if(signal?.aborted)return {status:'cancelled'};
   if(stored.status==='not-current'&&typeof renameDraft==='function')
     return renameDraft(verified,account,input.conversation,input.title,signal);
   return stored;
 };
}

const check=`
 SELECT current_database()='ef_quiz_qa_dev'
  AND current_user='ef_quiz_account_qa_runtime' AND session_user=current_user
  AND inet_server_addr() IS NULL
  AND pg_catalog.has_table_privilege(current_user,t,'SELECT')
  AND pg_catalog.has_table_privilege(current_user,r,'SELECT')
  AND pg_catalog.has_column_privilege(current_user,t,'id','INSERT')
  AND pg_catalog.has_column_privilege(current_user,t,'account_id','INSERT')
  AND pg_catalog.has_column_privilege(current_user,t,'title','INSERT')
  AND pg_catalog.has_column_privilege(current_user,t,'title','UPDATE')
  AND pg_catalog.has_column_privilege(current_user,t,'updated_at','UPDATE')
  AND NOT pg_catalog.has_column_privilege(current_user,t,'id','UPDATE')
  AND NOT pg_catalog.has_column_privilege(current_user,t,'account_id','UPDATE')
  AND (SELECT bool_and(pg_catalog.has_column_privilege(current_user,r,col,'INSERT'))
        FROM unnest(ARRAY['conversation_id','account_id','request_id','user_text','assistant_text']) AS cols(col))
  AND NOT pg_catalog.has_table_privilege(current_user,t,'DELETE,TRUNCATE')
  AND NOT pg_catalog.has_table_privilege(current_user,r,'UPDATE,DELETE,TRUNCATE')
  AS ready FROM (SELECT pg_catalog.to_regclass('ef_quiz_account_dev.chat_history_thread') AS t,
                 pg_catalog.to_regclass('ef_quiz_account_dev.chat_history_turn') AS r) AS tables
  WHERE t IS NOT NULL AND r IS NOT NULL`;
export async function verifyAccountHistoryStorage(db){
 try{const {rows}=await db.query(check);return rows?.length===1&&rows[0].ready===true;}
 catch{return false;}
}
