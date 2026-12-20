// Read only the metadata for the additive migration; base identity and grants
// must already have passed the existing standing service preflight.
const schema=`WITH relation AS (
 SELECT pg_catalog.to_regclass('ef_quiz_account_dev.chat_path_observation') AS oid
), columns AS (
 SELECT a.attname, pg_catalog.format_type(a.atttypid,a.atttypmod) AS kind, a.attnotnull
 FROM relation r JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid
 WHERE a.attnum>0 AND NOT a.attisdropped
), validated AS (
 SELECT c.conname FROM relation r JOIN pg_catalog.pg_constraint c ON c.conrelid=r.oid
 WHERE c.contype='c' AND c.convalidated
)
SELECT (
 (SELECT count(*) FROM columns WHERE NOT attnotnull AND (
   (attname='event_day' AND kind='date') OR
   (attname IN ('event_key','corrected_fact') AND kind='text')
 ))=3
 AND (SELECT count(*) FROM validated
   WHERE conname IN ('ef399_event_metadata_pair','ef399_corrected_fact_scope'))=2
) AS ready`;

export async function verifyFreeformSchema(db) {
 if(typeof db?.query!=='function') return false;
 try{return (await db.query(schema)).rows[0]?.ready===true;}catch{return false;}
}
