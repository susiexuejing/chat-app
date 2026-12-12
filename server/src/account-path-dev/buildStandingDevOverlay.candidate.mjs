// EF-399 review builder: creates a four-file source overlay in a new directory.
// It cannot edit a running release, restart anything, enable a route, or access configuration.
import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,writeFile,realpath} from 'node:fs/promises';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';

const pins={
  'src/quiz-public/runtime.mjs':'b44b3bbd9e833aad614ad06488e29f03fe4b8e0f',
  'src/quiz-public/unix-http.mjs':'315f46c54332891a366dd6dd6d7004ff6ba4294c',
  'qa/ef394-pnvs-offline/quiz-account.mjs':'d996965483f19536cdb0c4da83b489ac0fc9bd7a',
  'qa/ef394-pnvs-offline/quiz-http-offline.mjs':'41ed48378ead154f6dfaafc78c91ab43d1f8c481',
};
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function exactlyOnce(s,before,after){
  if (s.split(before).length!==2) throw new Error('EF-399: source anchor changed');
  return s.replace(before,()=>after);
}
const encloses=(a,b)=>{const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};

export function patchStandingAccountSource(path,s,{withFixtureSender=false}={}) {
  if(path==='qa/ef394-pnvs-offline/quiz-http-offline.mjs'){
    const anchor='export function createDevAccountTransport(options) {';
    return exactlyOnce(s,anchor,`export function readDevAccountCredentials(header) {
  return readCredentials(header,routes.devAccount.bindName,routes.devAccount.sessionName);
}

${anchor}`);
  }
  if (path==='qa/ef394-pnvs-offline/quiz-account.mjs') {
    const arg='export function createOfflineQuizAccount({ sessionKey, accountKey, score,';
    s=exactlyOnce(s,arg,arg+' onCredentialsResolver,');
    const anchor="  const anonymous = { status: 'login-required' };";
    return exactlyOnce(s,anchor,`  // Provide the existing closure only to the private, in-process runtime.
  if (typeof onCredentialsResolver==='function') onCredentialsResolver(input=>{
    const args=credentials(input);
    return args ? {browserDigest:args[0],sessionDigest:args[1]} : null;
  });
${anchor}`);
  }
  if(path==='src/quiz-public/unix-http.mjs'){
    const anchor="const bounded=12288,";
    return exactlyOnce(s,anchor,`for (const key of ['GET chat-path','POST chat-path/note','POST chat-path/unlink']) route.add(key);
${withFixtureSender?"route.add('POST chat-path/rehearse');":""}
${anchor}`);
  }
  if(path==='src/quiz-public/runtime.mjs'){
    const importAnchor="import {createDevAccountTransport} from '../../qa/ef394-pnvs-offline/quiz-http-offline.mjs';";
    s=exactlyOnce(s,importAnchor,`import {createDevAccountTransport,readDevAccountCredentials} from '../../qa/ef394-pnvs-offline/quiz-http-offline.mjs';
import {composeStandingDevPath} from '../account-path-dev/composeStandingDevPath.candidate.mjs';
${withFixtureSender?"import {createStandingFixtureSenderForRuntime} from '../account-path-dev/standingFixtureSenderForRuntime.candidate.mjs';":""}`);
    const a='    const service=createOfflineQuizAccount({storage,db,preflight,provider,score:';
    s=exactlyOnce(s,a,'    let resolvePathCredentials;\n'+a);
    const b='      sessionTtlSeconds:900});';
    s=exactlyOnce(s,b,'      onCredentialsResolver: fn=>{resolvePathCredentials=fn;},\n'+b);
    const c='    let closed=false;\n    return {enabled:true,dispatch:(req,trusted)=>closed||!c.active()?hidden(req):dispatch(req,trusted),';
    return exactlyOnce(s,c,`    let accountDispatch=dispatch;
    if (standing && env.EF399_DEV_ACCOUNT_PATH==='1' && typeof resolvePathCredentials==='function') {
      try {
        ${withFixtureSender?"const sendSyntheticTurn=await createStandingFixtureSenderForRuntime({standing,env,db}).catch(()=>undefined);":""}
        accountDispatch=await composeStandingDevPath({enabled:true,environment:'DEV',db,dispatchQuiz:dispatch,${withFixtureSender?"sendSyntheticTurn,":""}
          resolveExistingSession: raw=>resolvePathCredentials(readDevAccountCredentials(raw)??{})});
      } catch { /* path stays closed and legacy account dispatch stays available */ }
    }
    let closed=false;
    return {enabled:true,dispatch:(req,trusted)=>closed||!c.active()?hidden(req):accountDispatch(req,trusted),`);
  }
  throw new Error('EF-399: unexpected input path');
}

export async function buildStandingDevOverlay(source,output,{withFixtureSender=false}={}) {
  const src=await realpath(source), target=resolve(output);
  const parent=await realpath(dirname(target));
  if(parent!==dirname(target)||encloses(src,target)||encloses(target,src)) throw new Error('EF-399: require a distinct output directory');
  if(withFixtureSender&&(dirname(parent)!==await realpath(tmpdir())||
    !/\/ef399-overlay-qa\.[A-Za-z0-9]{6,12}$/.test(parent)||target!==join(parent,'overlay')))
    throw new Error('EF-399: require a private isolated sender overlay directory');
  const overlay=[];
  for(const [path,expected] of Object.entries(pins)){
    const file=join(src,path), stat=await lstat(file);
    if(!stat.isFile()||await realpath(file)!==file||stat.size>96*1024) throw new Error('EF-399: invalid source');
    const raw=await readFile(file);
    if(gitBlob(raw)!==expected) throw new Error('EF-399: pinned source mismatch '+path);
    overlay.push([path,patchStandingAccountSource(path,raw.toString('utf8'),{withFixtureSender})]);
  }
  await mkdir(target,{mode:0o700});
  for(const [path,content] of overlay){
    await mkdir(dirname(join(target,path)),{recursive:true,mode:0o700});
    await writeFile(join(target,path),content,{flag:'wx',mode:0o600});
  }
  return overlay.map(([path,content])=>({path,sha256:createHash('sha256').update(content).digest('hex')}));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [source,out,...rest]=process.argv.slice(2);
  if(!source||!out||rest.length>1||(rest.length===1&&rest[0]!=='--with-fixture-sender'))
    throw new Error('EF-399: specify exact source and a new overlay directory');
  for(const row of await buildStandingDevOverlay(source,out,{withFixtureSender:rest.length===1})) console.log(row.sha256,row.path);
}
