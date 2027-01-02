// Distinct fixed DEV worker socket. Ordinary account UID cannot be the worker
// UID. Deployment provisions and permission-checks the socket; application
// never creates, chmods or rewrites its location from a request.
import {lstat} from 'node:fs/promises';
import {createConnection} from 'node:net';
import {checkConnectedUnixPeer} from '../unix-owner-channel.mjs';
const dir='/run/ef399-dev-derived-owner',socketPath=dir+'/owner.sock';
const ints=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>a?.ino===b?.ino&&a?.dev===b?.dev;
const identities=(o,a,w,g)=>[o,a,w,g].every(ints)&&new Set([o,a,w]).size===3;
async function present(ownerUid,workerGid){try{
 const p=await lstat(dir),s=await lstat(socketPath);
 return p.isDirectory()&&p.uid===ownerUid&&p.gid===workerGid&&(p.mode&0o777)===0o710&&s.isSocket()&&s.uid===ownerUid&&s.gid===workerGid&&(s.mode&0o777)===0o660?s:null;
}catch{return null;}}
export function makeUnixDerivedWorkerConnector({enabled=false,environment,ownerUid,accountUid,workerUid,workerGid}={}){
 if(enabled!==true||environment!=='DEV'||!identities(ownerUid,accountUid,workerUid,workerGid)||process.getuid?.()!==workerUid)return undefined;
 const handles=new WeakMap();
 return Object.freeze({
  async connectOwner(signal){
   const first=await present(ownerUid,workerGid);if(!first||signal?.aborted)return null;
   const sock=createConnection({path:socketPath});let ready;
   try{
    ready=await new Promise(resolve=>{let done=false;const finish=x=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(x);};const cancel=()=>{sock.destroy();finish(false);};const timer=setTimeout(cancel,1000);sock.once('connect',()=>finish(true));sock.once('error',()=>finish(false));sock.once('close',()=>finish(false));signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();});
    if(!ready||signal?.aborted||!same(first,await present(ownerUid,workerGid))||!await checkConnectedUnixPeer(sock,ownerUid)||signal?.aborted){sock.destroy();return null;}
    const handle=Object.freeze({socket:sock});handles.set(handle,first);return handle;
   }catch{sock.destroy();return null;}
  },
  async verifyOwnerPeer(h){return !!handles.get(h)&&same(handles.get(h),await present(ownerUid,workerGid))&&await checkConnectedUnixPeer(h.socket,ownerUid);}
 });
}
export function acceptUnixDerivedBudgetConnections({enabled=false,environment,ownerUid,accountUid,workerUid,workerGid,onConnection,server}={}){
 if(enabled!==true||environment!=='DEV'||!identities(ownerUid,accountUid,workerUid,workerGid)||process.getuid?.()!==ownerUid||!server||typeof onConnection!=='function')return undefined;
 const handles=new WeakSet();let active=0;
 server.on('connection',sock=>{
  sock.once('error',()=>{});if(active>=2){sock.destroy();return;}active++;sock.once('close',()=>active--);
  void(async()=>{if(!await present(ownerUid,workerGid)||!await checkConnectedUnixPeer(sock,workerUid)){sock.destroy();return;}const h=Object.freeze({socket:sock});handles.add(h);try{await onConnection(h);}finally{handles.delete(h);sock.destroy();}})().catch(()=>sock.destroy());
 });
 return Object.freeze({verifyWorkerPeer:async h=>handles.has(h)&&!h.socket.destroyed&&!!await present(ownerUid,workerGid)&&await checkConnectedUnixPeer(h.socket,workerUid)});
}
