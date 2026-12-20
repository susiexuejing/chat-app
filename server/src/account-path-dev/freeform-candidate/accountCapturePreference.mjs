const S='ef_quiz_account_dev';
const digest=/^[a-f0-9]{64}$/;
const active=`SELECT s.account_id FROM ${S}.session s
 JOIN ${S}.chat_path_fixture_account f USING (account_id)
 WHERE s.browser_digest=$1 AND s.token_digest=$2
 AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()`;
const readSql=`WITH active AS (${active})
 SELECT p.capture_enabled FROM ${S}.chat_path_preference p JOIN active USING(account_id)`;
const writeSql=`WITH active AS (${active} FOR UPDATE OF s)
 UPDATE ${S}.chat_path_preference p SET capture_enabled=$3 FROM active
 WHERE p.account_id=active.account_id RETURNING p.capture_enabled`;

// DEV fixtures only. This does not enroll accounts, create preference rows,
// grant rights, send a model request, nor remove prior records.
export function createAccountCapturePreference({enabled=false,environment,db}={}) {
 if(enabled!==true||environment!=='DEV'||typeof db?.query!=='function')return undefined;
 const valid=s=>typeof s?.browserDigest==='string'&&typeof s?.sessionDigest==='string'&&
   digest.test(s.browserDigest)&&digest.test(s.sessionDigest);
 async function run(session,args,sql,signal) {
   if(signal?.aborted)return {status:'try-again'};
   if(!valid(session))return {status:'login-required'};
   try {
     const {rows}=await db.query(sql,[session.browserDigest,session.sessionDigest,...args]);
     if(rows.length!==1||typeof rows[0]?.capture_enabled!=='boolean')return {status:'not-current'};
     return {status:'ready',captureEnabled:rows[0].capture_enabled};
   }catch{return {status:'try-again'};}
 }
 return Object.freeze({
   read:(session,signal)=>run(session,[],readSql,signal),
   set:(session,captureEnabled,signal)=>typeof captureEnabled==='boolean'?
     run(session,[captureEnabled],writeSql,signal):Promise.resolve({status:'invalid-request'}),
 });
}
