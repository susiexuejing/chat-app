import {Buffer} from 'node:buffer';
import {createOwnerModelRelay} from './owner-model-relay.mjs';
import {composePendingTurnHandoff} from './pending-turn-handoff.mjs';
import {createExperimentalOwnerPlanGate} from './cognition-v02/ownerPlanGate.mjs';

const maxFrame=46000;
const maxResult=4096;
const id=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const unavailable=()=>({choices:[]});

// Attach to an already-authenticated private duplex only. Neither side opens
// a socket/port or trusts client headers for peer authentication.
export function attachFrames(socket,signal){
 if(!socket||typeof socket.destroy!=='function'||typeof socket[Symbol.asyncIterator]!=='function'||typeof socket.write!=='function')
   throw TypeError('private duplex required');
 const stop=()=>socket.destroy();
 signal.addEventListener('abort',stop,{once:true});
 if(signal.aborted)stop();
 const iterator=socket[Symbol.asyncIterator]();
 return {
  async get(){
   let current=Buffer.alloc(0);
   while(!signal.aborted){
    const next=await iterator.next();
    if(next.done)throw Error('closed channel');
    const data=Buffer.isBuffer(next.value)?next.value:Buffer.from(next.value);
    if(current.length+data.length>maxFrame)throw Error('frame too long');
    current=Buffer.concat([current,data]);
    const end=current.indexOf(10);
    if(end===-1)continue;
    if(end!==current.length-1||end===0)throw Error('expected one frame');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(current.subarray(0,end)));
   }
   throw Error('cancelled channel');
  },
  async put(frame,limit=maxFrame){
   if(signal.aborted||socket.destroyed)throw Error('closed channel');
   const bytes=Buffer.from(JSON.stringify(frame)+'\n','utf8');
   if(bytes.length>limit)throw Error('frame too long');
   await new Promise((resolve,reject)=>socket.write(bytes,e=>e?reject(e):resolve()));
  },
  close(){signal.removeEventListener('abort',stop);stop();},
 };
}

const deadline=outer=>{
 const cap=AbortSignal.timeout(21000);
 return outer?AbortSignal.any([cap,outer]):cap;
};

// Run once for each connection already accepted by the owner service.
// The deployment adapter must supply verifyAccountPeer without using frame
// content. Closing a connection cancels its provider request.
export function createBudgetOwnerChannel({
 enabled=false,environment,verifyAccountPeer,resolveApproval,guardedDispatch,dispatchProvider,onProviderTiming,verifyReady=async()=>false,enableCognition=false,resolveCognitionApproval,verifyCognitionReady=async()=>false,
}={}){
 if(enabled!==true||environment!=='DEV'||
   ![verifyAccountPeer,resolveApproval,guardedDispatch,dispatchProvider,verifyReady].every(f=>typeof f==='function')||enableCognition===true&&![resolveCognitionApproval,verifyCognitionReady].every(f=>typeof f==='function'))return undefined;
 return async function(handle,outerSignal){
   const close=new AbortController();
   const signal=deadline(outerSignal?AbortSignal.any([outerSignal,close.signal]):close.signal);
   let channel;
   const socket=handle?.socket;
   if(!socket)return;
   socket.once('error',()=>close.abort());
   try{
     if(await verifyAccountPeer(handle)!==true||signal.aborted){socket.destroy();return;}
   }catch{socket.destroy();return;}
   const cancel=()=>close.abort();
   socket.once('close',cancel);
   try{
    channel=attachFrames(socket,signal);
    const request=await channel.get();
    if(exact(request,['op'])&&request.op==='probe'){
      const ready=await verifyReady()===true;
      if(!signal.aborted)await channel.put({op:'readiness',ready});
      return;
    }
    if(exact(request,['op'])&&request.op==='cognition-probe'){
      const ready=enableCognition===true&&await verifyCognitionReady()===true;
      if(!signal.aborted)await channel.put({op:'readiness',ready});
      return;
    }
    const cognition=request?.op==='cognition-request';
    if(!exact(request,['op','requestId'])||!['request','cognition-request'].includes(request.op)||!id.test(request.requestId??'')||cognition&&enableCognition!==true)return;
    let seq=0;
    const privatePeer=async peer=>peer===handle&&!signal.aborted&&await verifyAccountPeer(peer)===true;
    const pending=async(peer,requestId)=>{
      if(peer!==handle||request.requestId!==requestId||seq>=(cognition?6:4))return null;
      const n=++seq;
      await channel.put({op:'resolve',requestId,n});
      const reply=await channel.get();
      return exact(reply,['op','n','pending'])&&reply.op==='proof'&&reply.n===n?reply.pending:null;
    };
    let response;
    if(cognition){
      if(await verifyCognitionReady()!==true)return;
      const relay=createExperimentalOwnerPlanGate({enabled:true,environment,isVerifiedPrivatePeer:privatePeer,resolvePendingPlan:pending,
        resolveApproval:resolveCognitionApproval,guardedDispatch,dispatchProvider});
      response=await relay(handle,{provider_request_id:request.requestId},signal);
    }else{
      const relay=createOwnerModelRelay({enabled:true,environment,isVerifiedPrivatePeer:privatePeer,resolvePending:pending,
        resolveApproval,guardedDispatch,dispatchProvider,onProviderTiming});
      response=await relay(handle,{requestId:request.requestId},signal);
    }
    if(!signal.aborted)await channel.put({op:'result',response:response?.choices?response:unavailable()},maxResult);
   }catch{/* Closed channel does not retry provider or refund. */}
   finally{socket.off('close',cancel);channel?.close();}
 };
}

// The account service supplies a connector for the one preconfigured owner and
// a transport-derived peer check. No history or identifiers are sent until it
// returns the right owner; the connection lives for only the current turn.
export function makeAccountBudgetHandoff({
 enabled=false,environment,connectOwner,verifyOwnerPeer,enableCognition=false,verifyCognitionPlan,
}={}){
 if(enabled!==true||environment!=='DEV'||![connectOwner,verifyOwnerPeer].every(f=>typeof f==='function') )return undefined;
 return ({resolveScope,verifyRuntimePlan}={})=>{
  const planVerifier=typeof verifyRuntimePlan==='function'?verifyRuntimePlan:verifyCognitionPlan;
  const effectiveCognition=enableCognition===true&&typeof planVerifier==='function';
  let handoff;
  const requestFromBudgetOwner=async({requestId,cognition=false},existingSignal)=>{
   const signal=deadline(existingSignal);
   let channel, socket;
   try{
    const peer=await connectOwner(signal);
    socket=peer?.socket;
    if(!socket)return unavailable();
    socket.once('error',()=>{});
    if(signal.aborted||await verifyOwnerPeer(peer)!==true||signal.aborted)return unavailable();
    channel=attachFrames(socket,signal);
    if(cognition&&!effectiveCognition)return unavailable();
    await channel.put({op:cognition?'cognition-request':'request',requestId});
    for(let n=1;n<=(cognition?7:5)&&!signal.aborted;n++){
     const frame=await channel.get();
     if(exact(frame,['op','response'])&&frame.op==='result')
       return Buffer.byteLength(JSON.stringify(frame),'utf8')<maxResult?frame.response:unavailable();
     if(!exact(frame,['op','requestId','n'])||frame.op!=='resolve'||frame.requestId!==requestId||frame.n!==n||n>(cognition?6:4))return unavailable();
     const proof=await handoff.resolvePending(requestId,signal);
     await channel.put({op:'proof',n,pending:proof??null});
    }
   }catch{/* Unavailable; do not replay this user turn. */}
   finally{channel?.close();if(!channel)socket?.destroy();}
   return unavailable();
  };
  handoff=composePendingTurnHandoff({enabled:true,environment,resolveScope,requestFromBudgetOwner,enableCognition:effectiveCognition,verifyCognitionPlan:planVerifier});
  const sender=handoff?.sendWithSharedBudget;
  if(sender&&effectiveCognition)Object.defineProperty(sender,'sendCognitionPlan',{value:handoff.sendCognitionPlan,enumerable:false});
  return sender;
 };
}


export async function probePrivateBudgetOwner({connectOwner,verifyOwnerPeer,signal,cognition=false}={}){
 if(![connectOwner,verifyOwnerPeer].every(f=>typeof f==='function'))return false;
 const cap=AbortSignal.timeout(1200);
 const gate=signal?AbortSignal.any([cap,signal]):cap;
 let channel,socket;
 try{
   const owner=await connectOwner(gate);
   socket=owner?.socket;
   if(!socket)return false;
   socket.once('error',()=>{});
   if(gate.aborted||await verifyOwnerPeer(owner)!==true||gate.aborted)return false;
   channel=attachFrames(socket,gate);
   await channel.put({op:cognition?'cognition-probe':'probe'});
   const frame=await channel.get();
   return exact(frame,['op','ready'])&&frame.op==='readiness'&&frame.ready===true&&!gate.aborted;
 }catch{return false;}
 finally{channel?.close();if(!channel)socket?.destroy();}
}
