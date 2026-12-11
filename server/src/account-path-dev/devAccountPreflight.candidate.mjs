// Read-only candidate preflight. Does not connect, migrate, grant, or enable anything.
// Existing DEV account-runtime identity pinned in quiz-public runtime (7fe3df5).
const target={database:'ef_quiz_qa_dev',role:'ef_quiz_account_qa_runtime'};
const namespace='ef_quiz_account_dev';
const capabilities=[
  ['chat_path_fixture_account',['SELECT']],
  ['session',['SELECT','UPDATE']], // SELECT FOR UPDATE uses UPDATE privilege; already part of standing auth.
  ['chat_path_preference',['SELECT','UPDATE']], // lock settings while saving; no user preference endpoint here.
  ['chat_path_observation',['SELECT','INSERT','UPDATE']],
  ['chat_path_continuation',['SELECT','INSERT']],
];
const identity=`SELECT current_database()=$1 AND current_user=$2 AND session_user=$2
  AND pg_catalog.inet_server_addr() IS NULL AS expected`;
const permissions=`SELECT rel IS NOT NULL AS present,
  COALESCE(pg_catalog.has_table_privilege(current_user,rel,$2),false) AS allowed
  FROM (SELECT pg_catalog.to_regclass($1) AS rel) AS target`;
export async function preflightDevAccountPath({db,enabled=false,environment}={}) {
  if (enabled!==true||environment!=='DEV') return {status:'closed'};
  if (typeof db?.query!=='function') return {status:'unavailable'};
  try {
    const matched=(await db.query(identity,[target.database,target.role])).rows[0];
    if (matched?.expected!==true) return {status:'wrong-target'};
    for (const [table,actions] of capabilities) {
      for (const action of actions) {
        const r=(await db.query(permissions,[namespace+'.'+table,action])).rows[0];
        if (r?.present!==true || r?.allowed!==true) return {status:'schema-not-ready'};
      }
    }
    return {status:'ready'};
  } catch {return {status:'unavailable'};}
}
