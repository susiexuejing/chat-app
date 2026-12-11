// EF-399 candidate only. No active route, operator arming, database grant, or provider.
import {closeSync,openSync,lstatSync,realpathSync} from 'node:fs';
import {join,isAbsolute,normalize} from 'node:path';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validId=id=>typeof id==='string'&&uuid.test(id);
const maxWindowMs=5*60_000;

// Only a fixed, already-created, private directory selected by the operator.
// The receipt contains no request ID, session value, chat text or provider data.
// Never delete it on timeout or failure; the caller may not reset the window.
export function createPrivateWindowClaim(directory) {
  return function claim(windowId) {
    if(!validId(windowId)||typeof directory!=='string'||!isAbsolute(directory)||normalize(directory)!==directory) return 'unavailable';
    let fd;
    try {
      const stat=lstatSync(directory);
      if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o777)!==0o700||realpathSync(directory)!==directory)
        return 'unavailable';
      fd=openSync(join(directory,'window-'+windowId+'.once'),'wx',0o600);
      closeSync(fd);
      return 'claimed';
    } catch(e) {
      return fd===undefined&&e?.code==='EEXIST'?'already-attempted':'unavailable';
    }
  };
}

// Both readArmedWindow and resolveEligibleFixture are private injected contracts.
// The former must verify operator ownership and integrity; the latter must resolve
// the existing session, active fixture enrolment AND its current stored opt-in.
export function createStandingFixtureReservation({
  enabled=false,environment,readArmedWindow,resolveEligibleFixture,claim,now=Date.now
}={}) {
  if(enabled!==true||environment!=='DEV')return async()=> 'limited';
  if(![readArmedWindow,resolveEligibleFixture,claim,now].every(x=>typeof x==='function'))
    throw new TypeError('missing standing fixture reservation dependencies');
  return async function reserve(auth,requestId) {
    if(!auth)return 'login-required';
    if(!validId(requestId))return 'limited';
    try {
      const window=await readArmedWindow();
      const fixture=await resolveEligibleFixture(auth);
      if(!validId(window?.id)||!validId(window?.fixtureId)||fixture?.id!==window.fixtureId||fixture.optedIn!==true)
        return 'limited';
      const clock=now();
      if(!Number.isSafeInteger(clock)||!Number.isSafeInteger(window.until)||window.until<=clock||window.until-clock>maxWindowMs)
        return 'limited';
      // No await after the last clock check before this synchronous exclusive create.
      const status=claim(window.id);
      return status==='claimed'?'admitted':status==='already-attempted'?status:'limited';
    } catch {return 'limited';}
  };
}
