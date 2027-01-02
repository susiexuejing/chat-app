import {Buffer} from 'node:buffer';
import {constants as C,closeSync,fstatSync,fsyncSync,lstatSync,openSync,writeSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
const id=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
type Scope={owner:string;job_id:string;purpose:string;provider_request_id:string};
// A one-time capability consumption, not a second budget ledger. The existing
// per-day shared ledger remains the sole spend reserve. Preserve this marker
// even on ambiguous failure or a subsequent budget denial. No raw content.
export function reserveDerivedJobOnce(book:string,scope:Scope,uid:number,now:number):boolean{
 if(!isAbsolute(book)||!id(scope.owner)||!id(scope.job_id)||!id(scope.provider_request_id)||!['memory_extract','mode_path_analysis'].includes(scope.purpose)||!Number.isSafeInteger(uid)||uid<0||!Number.isSafeInteger(now))return false;
 let fd:number|undefined,dirfd:number|undefined;
 try{
  const dir=dirname(book),meta=lstatSync(dir);
  if(!meta.isDirectory()||meta.uid!==uid||(meta.mode&0o077)!==0)return false;
  dirfd=openSync(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
  const live=fstatSync(dirfd);if(live.ino!==meta.ino||live.dev!==meta.dev||live.uid!==uid||(live.mode&0o077)!==0)return false;
  // UUID alone is the stable job identity across owner service restarts.
  const marker=join(dir,'ef427-job-'+scope.job_id+'.once');
  fd=openSync(marker,C.O_CREAT|C.O_EXCL|C.O_WRONLY|C.O_NOFOLLOW,0o600);
  const data=Buffer.from(JSON.stringify({owner:scope.owner,job_id:scope.job_id,purpose:scope.purpose,provider_request_id:scope.provider_request_id,at:now})+'\n');
  if(writeSync(fd,data)!==data.length)return false;
  fsyncSync(fd);fsyncSync(dirfd);return true;
 }catch{return false;}finally{if(fd!==undefined)closeSync(fd);if(dirfd!==undefined)closeSync(dirfd);}
}
