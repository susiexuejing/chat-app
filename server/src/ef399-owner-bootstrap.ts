import {createServer} from 'node:net';
import {once} from 'node:events';
import {attachEf399OwnerRuntime} from './ef399PairedOwnerRuntime';
import {attachEf427DerivedOwnerRuntime} from './ef427DerivedOwnerRuntime';
import {verifyInheritedUnixListener} from './ef399InheritedUnixListener';

async function main(){
 const env=process.env;
 if(env.NODE_ENV!=='development'||env.EF399_DEV_OWNER_PRIVATE!=='1'||
  env.LISTEN_PID!==String(process.pid)||(env.LISTEN_FDS!=='1'&&!(env.LISTEN_FDS==='2'&&env.EF427_DEV_BACKGROUND_OWNER==='1')))return false;
 // Explicit socket activation. Never fall back to a TCP port, public route,
 // alternate credential, arbitrary inherited fd, or a new ledger.
 const fds=env.LISTEN_FDS==='2'?[3,4]:[3];
 const ordinary=fds.find(fd=>verifyInheritedUnixListener(fd,'/run/ef399-dev-owner/owner.sock'));
 const derived=fds.find(fd=>verifyInheritedUnixListener(fd,'/run/ef399-dev-derived-owner/owner.sock'));
 if(!ordinary||fds.length===2&&(!derived||ordinary===derived))return false;
 const server=createServer();let background:ReturnType<typeof createServer>|undefined;
 let ready=false;
 server.on('connection',socket=>{if(!ready)socket.destroy();});
 const stop=()=>{ready=false;server.close();background?.close();};
 process.once('SIGTERM',stop);
 process.once('SIGINT',stop);
 try{
   server.listen({fd:ordinary});
   await once(server,'listening');
   const current=await attachEf399OwnerRuntime(server,{
     env,ordinaryCredential:env.DASHSCOPE_API_KEY||env.DASHSCOPE_API_KEY_LIGHT,
   });
   if(!current){server.close();return false;}
   ready=true;
   server.on('error',stop);
   if(derived!==undefined&&env.EF427_DEV_BACKGROUND_OWNER==='1'){
     try{
      background=createServer();let backgroundReady=false;
      background.on('connection',socket=>{if(!backgroundReady)socket.destroy();});
      background.listen({fd:derived});await once(background,'listening');
      const attached=await attachEf427DerivedOwnerRuntime(background,{env,ordinaryCredential:env.DASHSCOPE_API_KEY||env.DASHSCOPE_API_KEY_LIGHT});
      if(attached?.ready===true){backgroundReady=true;background.on('error',()=>{backgroundReady=false;background?.close();});}
      else background.close();
     }catch{if(background?.listening)background.close();}
   }
   return true;
 }catch{
   if(server.listening)server.close();
   return false;
 }
}
if(!await main())process.exitCode=1;
