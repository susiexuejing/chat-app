import { closeSync, openSync } from 'node:fs';

const FIXTURE = '开完会，最后那句话没人接。我还在想是不是我说错了。';
const WINDOW_MS = 5 * 60_000;

// Normal chat does not opt in to this rehearsal guard. A browser cannot arm
// the window, choose the message, reset the attempt, or open it in production.
export function admitDevLiveResponseQa(body: { liveResponseQa?: unknown; message?: unknown }, now: number,
  env: NodeJS.ProcessEnv = process.env, reserve: (end: number) => boolean = reserveOnHost): boolean {
  const raw = env.EF399_DEV_LIVE_RESPONSE_UNTIL;
  if (env.NODE_ENV !== 'development' || body.liveResponseQa!==true || body.message!==FIXTURE
    || !Number.isSafeInteger(now) || typeof raw!=='string' || !/^\d{13}$/.test(raw)) return false;
  const until=Number(raw);
  if (until<=now || until-now>WINDOW_MS) return false;
  return reserve(until);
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
