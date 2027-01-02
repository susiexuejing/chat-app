import {makeAccountBudgetHandoff,createBudgetOwnerChannel,probePrivateBudgetOwner} from './private-owner-channel.mjs';
import {acceptUnixBudgetConnections,makeUnixAccountConnector} from './unix-owner-channel.mjs';

export function bindStandingAccountToOwner(options={}){
 const connector=makeUnixAccountConnector(options);
 if(!connector)return undefined;
 const connectBudgetHandoff=makeAccountBudgetHandoff({...options,...connector});
 return Object.freeze({
   connectBudgetHandoff,
   verifyBudgetChannel:()=>probePrivateBudgetOwner(connector),
   ...(options.enableCognition===true?{verifyCognitionBudgetChannel:()=>probePrivateBudgetOwner({...connector,cognition:true})}:{}),
 });
}

// Executed only by the existing budget owner's runtime. The caller provides
// its secure config loader and real guard; no unverified request can supply
// a provider configuration, an owner, entitlement or price.
export function bindStandingBudgetOwner({
 enabled=false,environment,ownerUid,accountUid,accountGid,server,
 getApprovedConfig,guardedDispatch,dispatchProvider,verifyBudgetReadiness,onProviderTiming,enableCognition=false,getApprovedCognitionConfig,verifyCognitionReadiness,
}={}){
 if(enabled!==true||environment!=='DEV'||![getApprovedConfig,guardedDispatch,dispatchProvider,verifyBudgetReadiness]
   .every(f=>typeof f==='function')||enableCognition===true&&![getApprovedCognitionConfig,verifyCognitionReadiness].every(f=>typeof f==='function'))return undefined;
 let ingress;
 const channel=createBudgetOwnerChannel({enabled,environment,
   verifyAccountPeer:handle=>ingress?.verifyAccountPeer(handle)??false,
   async resolveApproval(owner,session,signal){
     if(typeof owner!=='string'||!owner||typeof session!=='string'||!session||signal?.aborted)return null;
     const config=await getApprovedConfig(owner);
     return config?.owner===owner&&config.enabled===true&&config.environment==='development'&&!signal?.aborted?
       {owner,config}:null;
   },
   guardedDispatch,dispatchProvider,onProviderTiming,verifyReady:verifyBudgetReadiness,enableCognition,
   verifyCognitionReady:enableCognition===true?verifyCognitionReadiness:async()=>false,
   async resolveCognitionApproval(owner,session,signal){
     if(enableCognition!==true||typeof owner!=='string'||!owner||typeof session!=='string'||!session||signal?.aborted)return null;
     const approval=await getApprovedCognitionConfig(owner,session);
     return approval?.owner===owner&&approval.config?.owner===owner&&approval.config.enabled===true&&approval.config.environment==='development'&&
       approval.experimentalCognitionApproved===true&&approval.approvedModel==='qwen3.6-plus'&&approval.approvedOutputCap===500&&!signal?.aborted?approval:null;
   },
 });
 ingress=acceptUnixBudgetConnections({enabled,environment,ownerUid,accountUid,accountGid,server,onConnection:channel});
 return ingress?Object.freeze({ready:true}):undefined;
}
