// CLI only: a single fixed DEV provider request, not a service or route.
import {readFile,lstat,readlink,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createRequire} from 'node:module';
import {BAILIAN_DEV_FIXTURE,createBailianDevFixtureCompletion} from './bailianDevCompletion.candidate.mjs';

const root='/var/www/chat-app/server';
const base='https://dashscope.aliyuncs.com/compatible-mode/v1';
const receipt='/tmp/ef399-bailian-single-20261211.receipt';
const keys=new Set(['NODE_ENV','MODEL_DEEP','DASHSCOPE_BASE_URL','DASHSCOPE_API_KEY','DASHSCOPE_API_KEY_LIGHT']);
let attempted=false;
let stage='arguments';
try {
  const [mode,pid,...rest]=process.argv.slice(2);
  if (!['--check','--run-once'].includes(mode)||!/^[1-9][0-9]{0,8}$/.test(pid??'')||rest.length) throw 0;
  stage='process-identity';
  const proc='/proc/'+pid;
  if ((await lstat(proc)).uid!==process.geteuid()||await readlink(proc+'/cwd')!==root) throw 0;
  stage='process-entry';
  const cmd=(await readFile(proc+'/cmdline','utf8')).split('\0');
  if (!cmd.some(arg=>arg===root+'/dist/index.js'||arg==='dist/index.js'||arg==='node '+root+'/dist/index.js')) throw 0;
  stage='runtime-settings';
  const env=new Map();
  for (const pair of (await readFile(proc+'/environ','utf8')).split('\0')) {
    const split=pair.indexOf('=');
    if (split<1) continue;
    const k=pair.slice(0,split);
    if (keys.has(k)) {
      const value=pair.slice(split+1);
      if (env.has(k)&&env.get(k)!==value) throw 0;
      env.set(k,value);
    }
  }
  stage='dev-marker';
  if (env.get('NODE_ENV')!=='development') throw 0;
  stage='config-file';
  // The verified DEV file is larger than 64 KiB. Read a bounded regular
  // file without following links; retain only settings needed for this request.
  const fd=await open(root+'/.env',constants.O_RDONLY|constants.O_NOFOLLOW);
  const configured=new Map();
  try {
    const cap=262144;
    const stat=await fd.stat();
    if (!stat.isFile()||stat.size>cap) throw 0;
    const buffer=Buffer.alloc(cap+1);
    try {
      let size=0;
      while (size<buffer.length) {
        const r=await fd.read(buffer,size,buffer.length-size,size);
        if (!r.bytesRead) break;
        size+=r.bytesRead;
      }
      if (size>cap) throw 0;
      const parsed=createRequire(root+'/package.json')('dotenv').parse(buffer.subarray(0,size));
      for (const key of keys) if (Object.hasOwn(parsed,key)) configured.set(key,parsed[key]);
    } finally {buffer.fill(0);}
  } finally {await fd.close();}
  stage='provider-settings';
  const setting=k=>env.has(k)?env.get(k):configured.get(k);
  if ((setting('DASHSCOPE_BASE_URL')||base)!==base||(setting('MODEL_DEEP')||'qwen3.6-plus')!=='qwen3.6-plus') throw 0;
  const apiKey=setting('DASHSCOPE_API_KEY')||setting('DASHSCOPE_API_KEY_LIGHT');
  if (!apiKey?.trim()) throw 0;
  if (mode==='--check') {
    console.log('EF399_PROVIDER_PREFLIGHT_OK_NO_CALL');
  } else {
    stage='one-time-reservation';
    const marker=await open(receipt,'wx',0o600); // Do not repeat even if the upstream response is ambiguous.
    try {
      await marker.writeFile('attempted\n');
      attempted=true;
      const run=createBailianDevFixtureCompletion({enabled:true,environment:'DEV',apiKey});
      const {usage}=await run({text:BAILIAN_DEV_FIXTURE,maxOutputTokens:160});
      const evidence={requests:1,model:'qwen3.6-plus',inputTokens:usage.inputTokens,outputTokens:usage.outputTokens};
      await marker.writeFile(JSON.stringify(evidence)+'\n');
      console.log(JSON.stringify(evidence));
    } finally {await marker.close();}
  }
} catch {
  console.log(attempted?'EF399_PROVIDER_ATTEMPT_RECEIPT_UNAVAILABLE_DO_NOT_REPEAT':'EF399_PROVIDER_PREFLIGHT_STOPPED_NO_CALL '+stage);
  process.exitCode=1;
}
