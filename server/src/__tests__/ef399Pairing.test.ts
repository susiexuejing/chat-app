import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEf399Pairing } from '../ef399Pairing';

async function fixture(run: (env: NodeJS.ProcessEnv, proof: string, moveTime: (ms: number) => void, now: () => number) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'ef399-pairing-'));
  const proof = randomBytes(32).toString('base64url');
  let t = 1000;
  const env = {
    NODE_ENV: 'development', EF399_DEV_FREEFORM_ENABLED: '1', EF399_DEV_FREEFORM_PAIRING_ENABLED: '1',
    EF399_DEV_FREEFORM_UNTIL_MS: '61000', EF399_DEV_FREEFORM_PAIRING_DIR: root,
    EF399_DEV_FREEFORM_PAIRING_DIGEST: createHash('sha256').update(proof).digest('hex')
  };
  try { await run(env, proof, (ms) => { t += ms; }, () => t); }
  finally { await rm(root, { recursive: true, force: true }); }
}

test('EF-399 pairs only one authenticated session, and consumes proof across restarts', async () => {
  await fixture(async (env, proof, _moveTime, now) => {
    const first = createEf399Pairing(env, now);
    const competing = createEf399Pairing(env, now);
    expect(await first.claim('browser-a', randomBytes(32).toString('base64url'))).toBe(false);
    const result = await Promise.all([first.claim('browser-a', proof), competing.claim('browser-b', proof)]);
    expect(result.filter(Boolean)).toHaveLength(1);
    const pair = result[0] ? first : competing;
    const owner = result[0] ? 'browser-a' : 'browser-b';
    const other = result[0] ? 'browser-b' : 'browser-a';
    expect(pair.permits(owner)).toBe(true);
    expect(pair.permits(other)).toBe(false);
    expect(pair.close(other)).toBe(false);
    expect(pair.close(owner)).toBe(true);
    expect(pair.permits(owner)).toBe(false);
    expect(await createEf399Pairing(env, now).claim(owner, proof)).toBe(false);
  });
});

test('EF-399 default, production, and expiry stay closed', async () => {
  await fixture(async (env, proof, moveTime, now) => {
    expect(await createEf399Pairing({ ...env, NODE_ENV: 'production' }, now).claim('browser-a', proof)).toBe(false);
    expect(await createEf399Pairing({ ...env, EF399_DEV_FREEFORM_PAIRING_ENABLED: '0' }, now).claim('browser-a', proof)).toBe(false);
    const pair = createEf399Pairing(env, now);
    expect(await pair.claim('browser-a', proof)).toBe(true);
    moveTime(60_000);
    expect(pair.permits('browser-a')).toBe(false);
  });
});

test('EF-399 refuses a non-private claim directory', async () => {
  await fixture(async (env, proof, _moveTime, now) => {
    await chmod(env.EF399_DEV_FREEFORM_PAIRING_DIR!, 0o755);
    expect(await createEf399Pairing(env, now).claim('browser-a', proof)).toBe(false);
  });
});
