import {spawn} from 'node:child_process';
import {lstat} from 'node:fs/promises';
import {createConnection,createServer} from 'node:net';

const fixedDir='/run/ef399-dev-owner';
const fixedSocket=fixedDir+'/owner.sock';
const ints=v=>Number.isSafeInteger(v)&&v>=0;
const mode=s=>s.mode&0o777;
const same=(a,b)=>a?.ino===b?.ino&&a?.dev===b?.dev;

async function socketPresent(ownerUid,accountGid){
 try{
   const p=await lstat(fixedDir), s=await lstat(fixedSocket);
   return p.isDirectory()&&p.uid===ownerUid&&p.gid===accountGid&&mode(p)===0o710&&
      s.isSocket()&&s.uid===ownerUid&&s.gid===accountGid&&mode(s)===0o660?s:null;
 }catch{return null;}
}

// Linux kernel socket credentials, supplied by the connected descriptor. No
// peer hints come from the application protocol or a web request. Node's
// connected-handle FD is feature-detected; unsupported runtimes fail closed.
const checkPeerProgram=`import socket,struct,sys
try:
 s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM,fileno=3)
 domain=s.getsockopt(socket.SOL_SOCKET,getattr(socket,'SO_DOMAIN',39))
 raw=s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,struct.calcsize("3i"))
 peer=struct.unpack("3i",raw)[1]
 sys.exit(0 if domain==socket.AF_UNIX and peer==int(sys.argv[1]) else 1)
except (OSError,ValueError,AttributeError,struct.error):
 sys.exit(1)`;
export async function checkConnectedUnixPeer(socket,uid){
 if(process.platform!=='linux'||!ints(uid)||socket?.destroyed)return false;
 const fd=socket?._handle?.fd;
 if(!ints(fd)||fd<3)return false;
 return new Promise(resolve=>{
   let done=false,t;
   const finish=ok=>{if(done)return;done=true;clearTimeout(t);resolve(ok);};
   try{
     const child=spawn('/usr/bin/python3',['-I','-c',checkPeerProgram,String(uid)],
       {stdio:['ignore','ignore','ignore',fd],env:{},windowsHide:true});
     t=setTimeout(()=>{child.kill();finish(false);},800);
     t.unref?.();
     child.once('error',()=>finish(false));
     child.once('exit',(code,halt)=>finish(code===0&&!halt&&!socket.destroyed));
   }catch{finish(false);}
 });
}

// The release operator sets up the private directory/socket, updates no public
// routing, and supplies numeric identities verified from the DEV services.
export function makeUnixAccountConnector({enabled=false,environment,ownerUid,accountUid,accountGid}={}){
 if(enabled!==true||environment!=='DEV'||!ints(ownerUid)||!ints(accountUid)||accountUid===ownerUid||
    !ints(accountGid)||process.getuid?.()!==accountUid)return undefined;
 const handles=new WeakMap();
 return Object.freeze({
   async connectOwner(signal){
    const first=await socketPresent(ownerUid,accountGid);
    if(!first||signal?.aborted)return null;
    const socket=createConnection({path:fixedSocket});
    let ready=false;
    try{
      ready=await new Promise(resolve=>{
       let finished=false;
       const finish=v=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(v);};
       const cancel=()=>{socket.destroy();finish(false);};
       const timer=setTimeout(cancel,1000);
       socket.once('connect',()=>finish(true));socket.once('error',()=>finish(false));socket.once('close',()=>finish(false));
       signal?.addEventListener('abort',cancel,{once:true});
       if(signal?.aborted)cancel();
      });
      if(!ready||signal?.aborted||!same(first,await socketPresent(ownerUid,accountGid))||
         !await checkConnectedUnixPeer(socket,ownerUid)||signal?.aborted){socket.destroy();return null;}
      const handle=Object.freeze({socket});
      handles.set(handle,first);
      return handle;
    }catch{socket.destroy();return null;}
   },
   async verifyOwnerPeer(handle){
     const pinned=handles.get(handle);
     return !!pinned&&same(pinned,await socketPresent(ownerUid,accountGid))&&await checkConnectedUnixPeer(handle.socket,ownerUid);
   },
 });
}

// Accept server socket created and permissioned by deployment. The owner
// process never renames, chmods, purges or creates a directory from a request.
export function acceptUnixBudgetConnections({enabled=false,environment,ownerUid,accountUid,accountGid,onConnection,server}={}){
 if(enabled!==true||environment!=='DEV'||!ints(ownerUid)||!ints(accountUid)||accountUid===ownerUid||
    !ints(accountGid)||process.getuid?.()!==ownerUid||!server||typeof onConnection!=='function')return undefined;
 const handles=new WeakSet();
 let occupied=0;
 server.on('connection',socket=>{
   socket.once('error',()=>{});
   if(occupied>=4){socket.destroy();return;}
   occupied++;
   socket.once('close',()=>{occupied--;});
   void (async()=>{
    if(!await socketPresent(ownerUid,accountGid)||!await checkConnectedUnixPeer(socket,accountUid)){socket.destroy();return;}
    const h=Object.freeze({socket});
    handles.add(h);
    try{await onConnection(h);}finally{handles.delete(h);socket.destroy();}
   })().catch(()=>socket.destroy());
 });
 return Object.freeze({verifyAccountPeer:async h=>handles.has(h)&&!h.socket.destroyed&&
   !!await socketPresent(ownerUid,accountGid)&&await checkConnectedUnixPeer(h.socket,accountUid)});
}

export function createDormantUnixOwnerServer(){return createServer({pauseOnConnect:false});}
