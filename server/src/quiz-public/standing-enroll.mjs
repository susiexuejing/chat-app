import {readStandingDevPlan} from './standing-plan.mjs';

const DAY=86400000, BEIJING=28800000;
export function makeStandingDay({release,recipientDigest,now=Date.now}) {
  const t=now(),from=Math.floor((t+BEIJING)/DAY)*DAY-BEIJING;
  if(!Number.isSafeInteger(t)||t<=0)throw new Error('invalid DEV clock');
  const day=new Date(from+BEIJING).toISOString().slice(0,10).replaceAll('-','');
  const raw={runId:'standing-dev-'+day,release,from,until:from+DAY,subjects:[{digest:recipientDigest,limit:3}]};
  readStandingDevPlan(JSON.stringify(raw),()=>t);
  return raw;
}

// Pass a dedicated owner client, never the account runtime role or a pool.
// The only output is the plan reference and recipient digest, not credentials.
// Reenrolling the same day must never restore spent or revoked slots.
export async function enrollStandingDay(db,args) {
  if(typeof db?.query!=='function')throw new TypeError('dedicated DEV migration client required');
  const plan=makeStandingDay(args);
  const {runId,release,from,until,subjects:[{digest}]}=plan;
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO ef_quiz_account_dev.run_budget
      (run_id,release_id,subject_digest,operation,starts_ms,ends_ms,max_calls)
      SELECT $1,$2,$3,op,$4,$5,3 FROM (VALUES ('send'),('verify')) AS ops(op)
      ON CONFLICT DO NOTHING`,[runId,release,digest,from,until]);
    const {rows}=await db.query(`SELECT operation,release_id,subject_digest,
      starts_ms::text AS starts_ms,ends_ms::text AS ends_ms,max_calls,revoked
      FROM ef_quiz_account_dev.run_budget WHERE run_id=$1 ORDER BY operation FOR SHARE`,[runId]);
    if(rows?.length!==2 || rows[0].operation!=='send'||rows[1].operation!=='verify'||
       rows.some(r=>r.release_id!==release||r.subject_digest!==digest||r.starts_ms!==String(from)||
         r.ends_ms!==String(until)||r.max_calls!==3||r.revoked!==false))
      throw new Error('DEV day already bound, revoked, or incomplete');
    await db.query('COMMIT');
    return plan;
  } catch(e) {
    await db.query('ROLLBACK');
    throw e;
  }
}
