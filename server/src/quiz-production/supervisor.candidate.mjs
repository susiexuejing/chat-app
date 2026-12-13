import {lstat,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {startProductionQuizCandidate} from './service.candidate.mjs';

const adapter='/etc/ef-ceshi-production/binding.mjs';
const configDir='/etc/ef-ceshi-production';

async function binding() {
 const [dir,file,actual]=await Promise.all([lstat(configDir),lstat(adapter),realpath(adapter)]);
 if(!dir.isDirectory()||dir.uid!==0||(dir.mode&0o022)!==0||
    !file.isFile()||file.uid!==0||(file.mode&0o022)!==0||actual!==adapter)
   throw new Error('untrusted binding');
 return (await import(pathToFileURL(adapter).href)).loadProductionBinding();
}

// Importing this module does not start a process. No fallback bindings or
// credentials. Production configuration is supplied outside the release.
export async function supervise({env={},loadBinding=binding,start=startProductionQuizCandidate,signals=process}={}){
 if(env.EF_QUIZ_PROD_MODE!=='approved-public-ceshi'||
    !/^[0-9a-f]{64}$/.test(env.EF_QUIZ_PROD_MANIFEST??''))return false;
 let closing=false,abort;
 const stopped=new Promise(resolve=>{abort=resolve;});
 const signal=()=>{closing=true;abort();};
 let server;
 signals.on('SIGTERM',signal);
 signals.on('SIGINT',signal);
 try {
  const inputs=await loadBinding();
  if(closing)return false;
  const {security}=inputs;
  server=await start({...inputs,env,security:{active:()=>!closing&&security?.active()===true}});
  await stopped;
  return true;
 } finally {
  signals.off('SIGTERM',signal);
  signals.off('SIGINT',signal);
  await server?.close();
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
  if(!await supervise({env:process.env})){
   console.error('Quiz production activation not configured');
   process.exitCode=1;
  }
 } catch {
  console.error('Quiz production service refused startup');
  process.exitCode=1;
 }
}
