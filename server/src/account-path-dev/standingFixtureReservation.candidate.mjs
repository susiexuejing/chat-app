// EF-399 candidate only. No active route, operator arming, database grant, or provider.
import {closeSync,openSync,lstatSync,realpathSync,constants,fstatSync,readSync} from 'node:fs';
import {join,isAbsolute,normalize,dirname} from 'node:path';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validId=id=>typeof id==='string'&&uuid.test(id);
const maxWindowMs=5*60_000;

// A reviewed DEV operator provides this file; the application never creates or updates it.
// Format is one fixed-width line: window UUID, fixture UUID, deadline milliseconds.
// A separate service-owned receipt dir persists across application restarts.
export function createOperatorWindowReader(file,{operatorUid=0}={}) {
  return function readWindow() {
    if(typeof file!=='string'||!isAbsolute(file)||normalize(file)!==file||
      !Number.isSafeInteger(operatorUid)||operatorUid<0)return null;
    let fd;
    try{
      const parent=dirname(file), dir=lstatSync(parent);
      if(!dir.isDirectory()||dir.uid!==operatorUid||(dir.mode&0o022)!==0||realpathSync(parent)!==parent)return null;
      fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      const stat=fstatSync(fd);
      if(!stat.isFile()||stat.uid!==operatorUid||stat.nlink!==1||(stat.mode&0o022)!==0||stat.size!==88)return null;
      const buf=Buffer.alloc(89);
      if(readSync(fd,buf,0,buf.length,null)!==88||buf[87]!==10)return null;
      const [id,fixtureId,end,...extra]=buf.toString('latin1',0,87).split(' ');
      if(extra.length||!validId(id)||!validId(fixtureId)||!/^\d{13}$/.test(end))return null;
      return {id,fixtureId,until:Number(end)};
    }catch{return null;}
    finally{if(fd!==undefined)closeSync(fd);}
  };
}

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
  return async function reserve(auth,requestId,signal) {
    if(!auth)return 'login-required';
    if(!validId(requestId)||signal?.aborted)return 'limited';
    try {
      const window=await readArmedWindow();
      const fixture=await resolveEligibleFixture(auth);
      if(!validId(window?.id)||!validId(window?.fixtureId)||fixture?.id!==window.fixtureId||fixture.optedIn!==true)
        return 'limited';
      const clock=now();
      if(signal?.aborted||!Number.isSafeInteger(clock)||!Number.isSafeInteger(window.until)||window.until<=clock||window.until-clock>maxWindowMs)
        return 'limited';
      // No await after the last clock check before this synchronous exclusive create.
      const status=claim(window.id);
      return status==='claimed'?'admitted':status==='already-attempted'?status:'limited';
    } catch {return 'limited';}
  };
}
