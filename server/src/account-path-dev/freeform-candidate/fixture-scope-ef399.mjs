const SMALL=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sql=`SELECT s.account_id AS id
 FROM ef_quiz_account_dev.session s
 JOIN ef_quiz_account_dev.chat_path_fixture_account f USING (account_id)
 WHERE s.browser_digest=$1 AND s.token_digest=$2
 AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()`;
export function resolveAdmittedAccount({db,enabled=false,environment}={}){
 if(enabled!==true||environment!=='DEV')return async()=>null;
 if(typeof db?.query!=='function')throw TypeError('fixture lookup required');
 return async verified=>{
   const {browserDigest,sessionDigest}=verified??{};
   if(typeof browserDigest!=='string'||typeof sessionDigest!=='string'||!SMALL.test(browserDigest)||!SMALL.test(sessionDigest))return null;
   try{
     const {rows}=await db.query(sql,[browserDigest,sessionDigest]);
     return rows?.length===1&&typeof rows[0]?.id==='string'&&ID.test(rows[0].id)?{id:rows[0].id}:null;
   }catch{return null;}
 };
}