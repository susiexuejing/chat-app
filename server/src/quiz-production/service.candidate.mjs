import {prepareProductionQuiz} from './bootstrap.candidate.mjs';
import {createProductionPeerConnector} from './pg-peer.candidate.mjs';
import {verifyProductionManifest} from './release-check.candidate.mjs';
import {createRotatingProductionSms} from './rotating-sms.candidate.mjs';
import {listenProductionUnix} from './unix-ingress.candidate.mjs';

// Candidate composition only. No import-time effects and no default source of
// approval, production keys or provider credentials. The native supervisor must
// supply those separately. File hashes are not authorization.
export async function startProductionQuizCandidate({
 env={},pinned,security,readManifest,verifyApprovals,loadKeySet,readSmsConfig,loadCredentials,
}={}, {
 listen=listenProductionUnix,connectFactory=createProductionPeerConnector,prepare=prepareProductionQuiz,
 makeSms=createRotatingProductionSms,
}={}){
 const active=()=>{try{return security?.active()===true;}catch{return false;}};
 if(env.EF_QUIZ_PROD_MODE!=='approved-public-ceshi'||
    !/^[a-f0-9]{64}$/.test(env.EF_QUIZ_PROD_MANIFEST??'')||
    pinned?.digest!==env.EF_QUIZ_PROD_MANIFEST||!active()||
    [readManifest,verifyApprovals,loadKeySet,readSmsConfig,loadCredentials].some(f=>typeof f!=='function')||
    Object.keys(env).some(k=>k.startsWith('PG')||k.startsWith('EF_QUIZ_')&&
     k!=='EF_QUIZ_PROD_MODE'&&k!=='EF_QUIZ_PROD_MANIFEST'))throw new Error('Quiz runtime not approved');
 const document=await readManifest();
 const manifest=await verifyProductionManifest({document,pinned,verifyApprovals});
 if(!manifest.verified||!active())throw new Error('Quiz runtime not approved');
 return listen(()=>prepare({
  env,security:{active},connectPeer:connectFactory({env}),loadKeySet,
  readApprovedManifest:async(digest)=>active()&&digest===manifest.digest?manifest:null,
  loadSms:async(digest)=>{
   if(!active()||digest!==manifest.digest)throw new Error('Quiz runtime not approved');
   const config=await readSmsConfig(digest);
   // The source knows what it may issue for this exact release. Never allow
   // configuration data to supply its own activation predicate.
   const provider=makeSms({config:{...config,active},
    loadCredentials:({signal})=>loadCredentials({digest,signal})});
   if(!active()||(await provider.health()).status!=='ready'||!active())throw new Error('SMS not ready');
   return provider;
  },
 }),active);
}
