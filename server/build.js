import * as esbuild from 'esbuild';
import { createRequire } from 'module';
import { copyFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const pkg = require('./package.json');
const dependencies = pkg.dependencies || {};
const externalList = Object.keys(dependencies).filter(dep => dep !== 'dayjs');
try {
  await esbuild.build({
    entryPoints: ['src/index.ts', 'src/ef399-owner-bootstrap.ts', 'src/ef427-worker-bootstrap.mjs', 'src/ef427-scope-register-bootstrap.mjs'],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    outdir: 'dist',
    external: externalList,
  });
  if (process.env.EF400_STAGE_DEV_ACCOUNT_MODULE === '1') {
    // Approved DEV artifact only; the independent account service is not
    // restarted by the main app release. No environment/data is copied.
    await copyFile(
      new URL('./src/account-path-dev/freeform-candidate/unix-owner-channel.mjs', import.meta.url),
      new URL('./dist/ef399-standing-unix-owner-channel.mjs', import.meta.url),
    );
  }
  console.log('⚡ Build complete!');

} catch (e) {
  console.error(e);
  process.exit(1);
}
