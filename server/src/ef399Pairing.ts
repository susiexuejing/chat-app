import { createHash, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export function createEf399Pairing(env: NodeJS.ProcessEnv, now = Date.now, uid = process.getuid?.()) {
  const root = env.EF399_DEV_FREEFORM_PAIRING_DIR;
  const expected = env.EF399_DEV_FREEFORM_PAIRING_DIGEST;
  const expires = Number(env.EF399_DEV_FREEFORM_UNTIL_MS);
  let state: 'ready' | 'claiming' | 'active' | 'ended' = 'ready';
  let sessionOwner: string | undefined;
  const enabled = env.NODE_ENV === 'development' && env.EF399_DEV_FREEFORM_ENABLED === '1'
    && env.EF399_DEV_FREEFORM_PAIRING_ENABLED === '1' && Number.isInteger(uid)
    && typeof root === 'string' && isAbsolute(root)
    && typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected)
    && Number.isSafeInteger(expires);
  const isOpen = () => {
    const t = now();
    return enabled && Number.isSafeInteger(t) && expires > t && expires - t <= 600_000;
  };
  async function recordClaim(dirName: string, digest: string): Promise<boolean> {
    let file, dir;
    try {
      if (await realpath(dirName) !== dirName) return false;
      const stat = await lstat(dirName);
      if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0) return false;
      dir = await open(dirName, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      const verified = await dir.stat();
      if (verified.ino !== stat.ino || verified.dev !== stat.dev || verified.uid !== uid
          || (verified.mode & 0o077) !== 0) return false;
      file = await open(join(dirName, digest + '.used'),
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      await file.sync();
      await dir.sync();
      return true;
    } catch {
      return false;
    } finally {
      if (file) await file.close().catch(() => undefined);
      if (dir) await dir.close().catch(() => undefined);
    }
  }
  return Object.freeze({
    enabled,
    async claim(owner: string, proof: unknown): Promise<boolean> {
      if (!isOpen() || state !== 'ready' || !owner || !root || !expected
          || typeof proof !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(proof)) return false;
      const digest = createHash('sha256').update(proof, 'utf8').digest();
      if (!timingSafeEqual(digest, Buffer.from(expected, 'hex'))) return false;
      state = 'claiming';
      if (!(await recordClaim(root, expected)) || !isOpen()) { state = 'ended'; return false; }
      sessionOwner = owner;
      state = 'active';
      return true;
    },
    permits(owner: string): boolean {
      return isOpen() && state === 'active' && sessionOwner === owner;
    },
    close(owner: string): boolean {
      if (state !== 'active' || sessionOwner !== owner) return false;
      state = 'ended';
      sessionOwner = undefined;
      return true;
    },
  });
}
