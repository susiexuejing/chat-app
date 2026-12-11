import { Buffer } from 'node:buffer';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';

const FIXTURE = '开完会，最后那句话没人接。我还在想是不是我说错了。';
const WINDOW_MS = 5 * 60_000;
const WINDOW_PATH = '/run/ef399-dev-live-response.until';

// Normal chat does not opt in to this rehearsal guard. A browser cannot arm
// the window, choose the message, reset the attempt, or open it in production.
export function admitDevLiveResponseQa(body: { liveResponseQa?: unknown; message?: unknown }, now: number,
  env: NodeJS.ProcessEnv = process.env, reserve: (end: number) => boolean = reserveOnHost): boolean {
  if (env.NODE_ENV !== 'development' || body.liveResponseQa!==true || body.message!==FIXTURE
    || !Number.isSafeInteger(now)) return false;
  const raw = readWindow();
  if (raw===null || !/^\d{13}$/.test(raw)) return false;
  const until=Number(raw);
  if (until<=now || until-now>WINDOW_MS) return false;
  return reserve(until);
}

// A DEV operator opens the fixed, root-owned window without restarting chat.
function readWindow(): string | null {
  let fd: number | undefined;
  try {
    fd=openSync(WINDOW_PATH, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const meta=fstatSync(fd);
    if (!meta.isFile() || meta.uid!==0 || meta.nlink!==1 || (meta.mode&0o022)!==0 || meta.size!==14) return null;
    const bytes=Buffer.alloc(15);
    const length=readSync(fd,bytes,0,bytes.length,null);
    if (length!==14 || bytes[13]!==10) return null;
    return bytes.toString('ascii',0,13);
  } catch {return null;}
  finally {if (fd!==undefined) closeSync(fd);}
}

// Exclusive creation persists across workers, page refreshes and restarts.
// Leave the empty receipt on an ambiguous or failed attempt; never retry.
function reserveOnHost(until: number): boolean {
  try {
    const fd=openSync('/tmp/ef399-dev-live-response-'+until+'.once','wx',0o600);
    closeSync(fd);
    return true;
  } catch {return false;}
}
