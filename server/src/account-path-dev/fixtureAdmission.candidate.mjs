const DIGEST=/^[a-f0-9]{64}$/;
const fixtureActive=`SELECT EXISTS (
  SELECT 1 FROM ef_quiz_account_dev.session s
  JOIN ef_quiz_account_dev.chat_path_fixture_account f USING (account_id)
  WHERE s.browser_digest=$1 AND s.token_digest=$2
    AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()
) AS admitted`;

// Public requests cannot enroll a fixture. The verification input comes
// from the existing private cookie resolver, not the request body.
export function createFixtureAdmission({db,enabled=false,environment}={}) {
  if (enabled!==true||environment!=='DEV') return async()=>false;
  if (typeof db?.query!=='function') throw new TypeError('missing fixture lookup');
  return async function isSyntheticAccount(auth) {
    const {browserDigest,sessionDigest}=auth??{};
    if (typeof browserDigest!=='string'||typeof sessionDigest!=='string'
      ||!DIGEST.test(browserDigest)||!DIGEST.test(sessionDigest)) return false;
    try {
      const {rows}=await db.query(fixtureActive,[browserDigest,sessionDigest]);
      return rows.length===1&&rows[0]?.admitted===true;
    } catch {return false;}
  };
}

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const optedInFixture=`SELECT s.account_id AS id
  FROM ef_quiz_account_dev.session s
  JOIN ef_quiz_account_dev.chat_path_fixture_account f USING (account_id)
  JOIN ef_quiz_account_dev.chat_path_preference p USING (account_id)
  WHERE s.browser_digest=$1 AND s.token_digest=$2
    AND s.expires_at>clock_timestamp() AND f.expires_at>clock_timestamp()
    AND p.capture_enabled IS TRUE`;

// Resolve the fixture from an existing trusted session only; no request owner IDs,
// new grants, account enrollment, preference mutation, or identifiers in output logs.
export function createOptedInFixtureResolver({db,enabled=false,environment}={}) {
  if(enabled!==true||environment!=='DEV')return async()=>null;
  if(typeof db?.query!=='function')throw new TypeError('missing opt-in fixture lookup');
  return async function resolveFixture(auth) {
    const {browserDigest,sessionDigest}=auth??{};
    if(typeof browserDigest!=='string'||typeof sessionDigest!=='string'||
      !DIGEST.test(browserDigest)||!DIGEST.test(sessionDigest))return null;
    try{
      const {rows}=await db.query(optedInFixture,[browserDigest,sessionDigest]);
      const id=rows.length===1?rows[0]?.id:null;
      return typeof id==='string'&&uuid.test(id)?{id,optedIn:true}:null;
    }catch{return null;}
  };
}
