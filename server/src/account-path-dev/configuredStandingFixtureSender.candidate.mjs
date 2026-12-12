// Candidate only: the standing DEV runner may explicitly compose this adapter.
// No direct filesystem reads, credential transfer, grant changes, or outbound traffic here.
import {createBailianDevFixtureCompletion} from './bailianDevCompletion.candidate.mjs';
import {createBoundedStandingFixtureSender} from './boundedStandingFixtureSender.candidate.mjs';
import {createOperatorWindowReader,createPrivateWindowClaim} from './standingFixtureReservation.candidate.mjs';

export async function createConfiguredStandingFixtureSender({
  enabled=false,environment,db,loadModelCredential,armFile,claimDir,onUsage,request
}={}) {
  if(enabled!==true||environment!=='DEV')return undefined;
  if(typeof loadModelCredential!=='function'||typeof onUsage!=='function'||
    typeof armFile!=='string'||typeof claimDir!=='string')return undefined;
  try{
    // Exact alias; the approved runner resolves this server-side. Never falls back
    // to SMS, another process's environment, or user-provided credentials.
    const key=await loadModelCredential('ef399-bailian-dev');
    if(typeof key!=='string'||!key.trim()||key!==key.trim()||key.length>512||/[\r\n\u0000]/.test(key))return undefined;
    const complete=createBailianDevFixtureCompletion({enabled:true,environment,apiKey:key,...(request?{request}:{})});
    return createBoundedStandingFixtureSender({enabled:true,environment,db,onUsage,complete,
      readArmedWindow:createOperatorWindowReader(armFile),claim:createPrivateWindowClaim(claimDir)});
  }catch{return undefined;}
}
