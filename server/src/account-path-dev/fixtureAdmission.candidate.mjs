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
