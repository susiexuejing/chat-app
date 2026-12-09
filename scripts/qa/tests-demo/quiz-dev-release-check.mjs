/**
 * Read-only release check for the fixed DEV quiz host. This does not activate a
 * release or verify SMS, signup, a session, or persistence. Run against the
 * manifest.json inside the reviewed account-enabled static artifact.
 * Usage: node quiz-dev-release-check.mjs /path/to/manifest.json
 * Tests: node quiz-dev-release-check.mjs --self-test
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const root = 'https://dev.douhaoyu.cn/ceshi/';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/;
const asset = /^_expo\/static\/(?:js\/web\/entry-[a-z0-9]+\.js|css\/[a-z0-9._-]+\.css)$/i;
const fail = label => { throw new Error(label); };

async function boundedBody(res, limit, label) {
  if (!res.body) fail(label + ': empty body');
  const reader = res.body.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); fail(label + ': response too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

export async function verifyQuizDev(manifest, fetcher = globalThis.fetch) {
  if (!/^[a-f0-9]{40}$/.test(manifest?.commit ?? '') ||
      !digest.test(manifest?.archiveSha256 ?? '') ||
      !digest.test(manifest?.files?.['index.html'] ?? ''))
    fail('Expected the reviewed account-enabled release manifest');
  const critical = Object.keys(manifest.files).filter(name => asset.test(name));
  if (!critical.some(name => name.endsWith('.js')) ||
      !critical.some(name => name.endsWith('.css')) ||
      critical.some(name => !digest.test(manifest.files[name])))
    fail('Missing pinned browser assets');
  const get = async path => {
    const response = await fetcher(root + path, {
      method:'GET', redirect:'error', credentials:'omit', cache:'no-store',
      headers:{'Cache-Control':'no-cache'}, signal:AbortSignal.timeout(7000),
    });
    if (response.redirected) fail('Unexpected redirect');
    return response;
  };
  await Promise.all([['','index.html'],['login/','index.html'],...critical.map(p=>[p,p])].map(async ([path,name]) => {
    const label = path || 'quiz home';
    const r = await get(path);
    if (r.status !== 200) fail(label + ': expected HTTP 200, got ' + r.status);
    if (hash(await boundedBody(r, 12 * 1024 * 1024, label)) !== manifest.files[name])
      fail(label + ': not the reviewed build');
  }));
  await Promise.all(['result','kindness-result'].map(async route => {
    const r = await get('api/auth/v1/' + route);
    if (r.status !== 401) fail(route + ': expected guest HTTP 401, got ' + r.status);
    if (!/\bno-store\b/i.test(r.headers.get('cache-control') ?? '') || r.headers.has('set-cookie'))
      fail(route + ': incorrect guest cache or cookie policy');
    let body;
    try { body = JSON.parse((await boundedBody(r, 4096, route)).toString('utf8')); }
    catch { fail(route + ': invalid guest response'); }
    if (body?.status !== 'login-required') fail(route + ': login not required');
  }));
  return {commit:manifest.commit, staticFiles:2+critical.length, guestRoutes:2, smsRequests:0};
}

async function selfTest() {
  const manifest = {commit:'c'.repeat(40), archiveSha256:'a'.repeat(64), files:{
    'index.html':hash('reviewed HTML'),
    '_expo/static/js/web/entry-a1.js':hash('JS'),
    '_expo/static/css/global-a1.css':hash('CSS'),
  }};
  const mock = (variant) => async (url, init) => {
    assert.equal(init.method,'GET'); assert.equal(init.credentials,'omit'); assert.equal(init.redirect,'error');
    assert.ok(url.startsWith(root)); assert.equal(init.headers.Authorization,undefined);
    const route=url.slice(root.length);
    if(route.startsWith('api/')) {
      if (variant === 'old-preview') return new Response('Not found',{status:404});
      return Response.json({status:variant==='wrong-body'?'other':'login-required'},{
        status:401,headers:{'cache-control':variant==='cacheable'?'public':'no-store',
          ...(variant==='cookie'?{'set-cookie':'fixture=1'}:{})}
      });
    }
    return new Response(route.endsWith('.js')?'JS':route.endsWith('.css')?'CSS':variant==='wrong-build'?'other HTML':'reviewed HTML');
  };
  assert.deepEqual(await verifyQuizDev(manifest,mock()),{commit:'c'.repeat(40),staticFiles:4,guestRoutes:2,smsRequests:0});
  await assert.rejects(verifyQuizDev(manifest,mock('old-preview')),/expected guest HTTP 401/);
  await assert.rejects(verifyQuizDev(manifest,mock('wrong-build')),/not the reviewed build/);
  await assert.rejects(verifyQuizDev(manifest,mock('wrong-body')),/login not required/);
  await assert.rejects(verifyQuizDev(manifest,mock('cacheable')),/cache or cookie/);
  await assert.rejects(verifyQuizDev(manifest,mock('cookie')),/cache or cookie/);
  console.log('6 read-only release fixtures passed; no network or SMS.');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv[2] === '--self-test') await selfTest();
    else if (process.argv.length === 3)
      console.log(JSON.stringify(await verifyQuizDev(JSON.parse(await readFile(process.argv[2],'utf8')))));
    else fail('Usage: node quiz-dev-release-check.mjs /path/to/manifest.json');
  } catch(e) { console.error('DEV check failed: ' + e.message); process.exitCode=1; }
}
