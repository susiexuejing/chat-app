// No access granted by default. Only the operator configures the approved QA owner.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIGEST=/^[0-9a-f]{64}$/;
const principal=`SELECT current_database()='ef_quiz_qa_dev'
 AND current_user='ef_quiz_account_qa_runtime' AND session_user=current_user
 AND inet_server_addr() IS NULL AS ready`;
const query=`SELECT s.account_id AS id FROM ef_quiz_account_dev.session s
 WHERE s.browser_digest=$1 AND s.token_digest=$2 AND s.account_id=$3::uuid
 AND s.expires_at>clock_timestamp() AND clock_timestamp()<$4::timestamptz`;
export async function prepareReadOnlyScope({dev=false,enabled=false,db,owner,until,now=Date.now}={}){
 if(dev!==true||enabled!==true||typeof db?.query!=='function'||typeof owner!=='string'||!UUID.test(owner))return null;
 if(typeof until!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(until))return null;
 const deadline=Date.parse(until);
 const start=now();
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(deadline)||new Date(deadline).toISOString()!==until||deadline<=start||deadline>start+172800000)return null;
 try {const {rows}=await db.query(principal);if(rows?.length!==1||rows[0]?.ready!==true)return null;}
 catch{return null;}
 return async function resolveScopedOwner(proof){
  const t=now(), b=proof?.browserDigest,s=proof?.sessionDigest;
  if(!Number.isSafeInteger(t)||t<start||t>=deadline||typeof b!=='string'||typeof s!=='string'||!DIGEST.test(b)||!DIGEST.test(s))return null;
  try{
   const {rows}=await db.query(query,[b,s,owner,until]);
   return rows?.length===1&&rows[0]?.id===owner&&now()<deadline?{id:owner}:null;
  }catch{return null;}
 };
}
