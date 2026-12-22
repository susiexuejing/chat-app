// This is a deployment readiness check, not a migration. A DEV service that
// cannot yet read/write the narrow sidecar keeps its existing dispatcher.
const query=`
 WITH target AS (SELECT pg_catalog.to_regclass('ef_quiz_account_dev.chat_path_pending_episode') AS oid)
 SELECT current_database()='ef_quiz_qa_dev'
   AND current_user='ef_quiz_account_qa_runtime'
   AND session_user=current_user
   AND inet_server_addr() IS NULL
   AND (SELECT count(*)=10 AND COALESCE(bool_and(
       pg_catalog.has_column_privilege(current_user,oid,c.attnum,'SELECT')
     ),false)
      FROM pg_catalog.pg_attribute c WHERE c.attrelid=oid AND NOT c.attisdropped
        AND c.attname IN ('id','account_id','episode_id','origin_request_id','event_text','reaction_text','note','revision','unlinked_at','created_at'))
   AND (SELECT count(*)=4 AND COALESCE(bool_and(
        pg_catalog.has_column_privilege(current_user,oid,c.attnum,'INSERT')
     ),false)
      FROM pg_catalog.pg_attribute c WHERE c.attrelid=oid AND NOT c.attisdropped
        AND c.attname IN ('account_id','episode_id','origin_request_id','event_text'))
   AND pg_catalog.has_column_privilege(current_user,oid,'reaction_text','INSERT')
   AND (SELECT count(*)=4 AND COALESCE(bool_and(
        pg_catalog.has_column_privilege(current_user,oid,c.attnum,'UPDATE')
     ),false)
      FROM pg_catalog.pg_attribute c WHERE c.attrelid=oid AND NOT c.attisdropped
        AND c.attname IN ('event_text','note','revision','unlinked_at'))
   AND NOT pg_catalog.has_table_privilege(current_user,oid,'DELETE,TRUNCATE,REFERENCES,TRIGGER')
   AND NOT pg_catalog.has_column_privilege(current_user,oid,'account_id','UPDATE')
   AND NOT pg_catalog.has_column_privilege(current_user,oid,'origin_request_id','UPDATE')
   AND NOT pg_catalog.has_column_privilege(current_user,oid,'episode_id','UPDATE')
   AND NOT pg_catalog.has_column_privilege(current_user,oid,'id','INSERT,UPDATE')
   AND NOT pg_catalog.has_column_privilege(current_user,oid,'created_at','INSERT,UPDATE')
 AS ready FROM target WHERE oid IS NOT NULL`;
export async function verifyGenericStandingStorage({environment,db}={}){
 if(environment!=='DEV'||typeof db?.query!=='function')return false;
 try{const result=await db.query(query);return result.rows?.length===1&&result.rows[0].ready===true;}
 catch{return false;}
}
