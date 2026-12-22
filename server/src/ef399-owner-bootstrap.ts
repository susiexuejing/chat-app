import {createServer} from 'node:net';
import {once} from 'node:events';
import {attachEf399OwnerRuntime} from './ef399PairedOwnerRuntime';

async function main(){
 const env=process.env;
 if(env.NODE_ENV!=='development'||env.EF399_DEV_OWNER_PRIVATE!=='1'||
  env.LISTEN_PID!==String(process.pid)||env.LISTEN_FDS!=='1')return false;
 // Explicit socket activation. Never fall back to a TCP port, public route,
 // alternate credential, arbitrary inherited fd, or a new ledger.
 const server=createServer();
 let ready=false;
 server.on('connection',socket=>{if(!ready)socket.destroy();});
 const stop=()=>{ready=false;server.close();};
 process.once('SIGTERM',stop);
 process.once('SIGINT',stop);
 try{
   server.listen({fd:3});
   await once(server,'listening');
   const current=await attachEf399OwnerRuntime(server,{
     env,ordinaryCredential:env.DASHSCOPE_API_KEY||env.DASHSCOPE_API_KEY_LIGHT,
   });
   if(!current){server.close();return false;}
   ready=true;
   server.on('error',stop);
   return true;
 }catch{
   if(server.listening)server.close();
   return false;
 }
}
if(!await main())process.exitCode=1;
