// EF-399 candidate. Materializes only the pinned, non-sending standing account
// module closure, in a caller-provided staging directory. Never deploys or restarts.
import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';

export const standingModulePins=Object.freeze({
  "accountDispatch.candidate.mjs": "5dd6485c590aac087433e6dcd48b61868ebe070f",
  "pathTransport.mjs": "075848910edaac47f1fd586ae91e5fa074dd41a7",
  "syntheticTurn.candidate.mjs": "ce53c0e55e3a73cb37b9933151408208b4261ea2",
  "composeStandingDevPath.candidate.mjs": "a3d0abfe8014fef5deb9e39729f49b405621fea4",
  "devAccountPreflight.candidate.mjs": "2889fb9bc1fcfbf4540713d7de0881f6c05dd324",
  "pathSummary.mjs": "d72c15f08f2da335372d431a6870a4bca4b8a649",
  "fixtureAdmission.candidate.mjs": "6ddbd23d599aa63b92c219f5bc7f7711db1f8166",
  "pathStore.mjs": "6b6b2ac2ca117202e0ab41c41cdc27109904e634"
});
export const fixtureSenderModulePins=Object.freeze({
  "standingFixtureSenderForRuntime.candidate.mjs": "313adfe81a8528d24a22f78d36ad43627a582c29",
  "configuredStandingFixtureSender.candidate.mjs": "58ac1c3949191c884845ac780a75c6f9d1fc7b0c",
  "boundedStandingFixtureSender.candidate.mjs": "1f4a9d12c0f6f830a8b657d23c360020f23ea6d3",
  "bailianDevCompletion.candidate.mjs": "fd1b4ed040e82dba739338c02ab6a661e6514b1e",
  "accountTurn.mjs": "b1d40620de9e1e61b13fa5e2065a2454ee66aa77",
  "standingFixtureReservation.candidate.mjs": "31a0e3dfbf40877e9ac92b727c822b07c0c5ba26",
  "syntheticModelGenerator.candidate.mjs": "c48a32ea6be11e3461d679e597ffde2dd4a25fe9"
});
const here=fileURLToPath(new URL('.',import.meta.url));
const gitBlob=raw=>createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');

export async function addPinnedStandingModules(overlay,source=here,{withFixtureSender=false}={}) {
  const root=resolve(overlay), src=resolve(source);
  if(dirname(dirname(root))!==await realpath(tmpdir())||basename(root)!=='overlay'||
    !/^ef399-overlay-qa\.[A-Za-z0-9]{6,12}$/.test(basename(dirname(root))))throw new Error('invalid isolated staging directory');
  // Only the exact new module directory is created. It must not already exist.
  const parent=join(root,'src');
  if(await realpath(parent)!==parent||(await lstat(parent)).isDirectory()!==true)throw new Error('invalid staged source root');
  const target=join(parent,'account-path-dev');
  const files=[];
  const pins=withFixtureSender?{...standingModulePins,...fixtureSenderModulePins}:standingModulePins;
  for(const [name,sha] of Object.entries(pins)){
    const file=join(src,name), stat=await lstat(file);
    if(!stat.isFile()||stat.size>96*1024||await realpath(file)!==file)throw new Error('invalid candidate module');
    const bytes=await readFile(file);
    if(gitBlob(bytes)!==sha)throw new Error('candidate module does not match reviewed source');
    files.push({name,sha,bytes});
  }
  await mkdir(target,{mode:0o700});
  for(const {name,bytes} of files) await writeFile(join(target,name),bytes,{flag:'wx',mode:0o600});
  return files.map(({name,sha})=>({path:'src/account-path-dev/'+name,sha}));
}
