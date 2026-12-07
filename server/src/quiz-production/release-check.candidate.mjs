import {createHash} from 'node:crypto';
import {productionTarget} from './bootstrap.candidate.mjs';

const HEX64=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const ECS=/^i-[a-z0-9]{12,40}$/;
const ROLE_ID=/^[a-z0-9][a-z0-9:@._-]{2,100}$/i;
const ACCOUNT_REF=/^prod\/ceshi\/account\/[a-z0-9-]{4,64}$/;
const POLICY_VERSION=/^prod-quiz-[a-z0-9-]{3,50}$/;
const valid=(rx,value)=>typeof value==='string'&&rx.test(value);
const reject=()=>Object.freeze({verified:false});

// A native supervisor must provide these callbacks from protected, reviewed
// local sources. The file's JSON fields are NOT authorization evidence. No
// reads, cloud actions or activation occur if this helper is only imported.
export async function verifyProductionManifest({document,pinned,verifyApprovals}={}){
 try{
  if(!Buffer.isBuffer(document)||document.length===0||document.length>8192||
     typeof verifyApprovals!=='function'||!valid(COMMIT,pinned?.commit)||!valid(ECS,pinned.targetInstance)||
     !valid(HEX64,pinned.digest))return reject();
  const digest=createHash('sha256').update(document).digest('hex');
  if(digest!==pinned.digest)return reject();
  const m=JSON.parse(document.toString('utf8'));
  if(!m||m.schema!=='ceshi-release-v1'||m.site!==productionTarget.site||m.database!==productionTarget.database||
     m.ingressPath!==productionTarget.ingressPath||m.commit!==pinned.commit||m.targetInstance!==pinned.targetInstance||
     !valid(HEX64,m.frontendSha256)||m.frontendSha256!==pinned.frontendSha256||
     !valid(HEX64,m.backendSha256)||m.backendSha256!==pinned.backendSha256||
     !valid(ACCOUNT_REF,m.accountReference)||!valid(POLICY_VERSION,m.consentVersion))return reject();
  for(const field of ['privacyNotice','terms']){
   const policyURL=new URL(m[field]);
   if(policyURL.origin!=='https://'+productionTarget.site||policyURL.username||policyURL.password||
      policyURL.search||policyURL.hash||!policyURL.pathname.startsWith('/ceshi/legal/'))return reject();
  }
  const evidence=await verifyApprovals(digest);
  if(!evidence||evidence.digest!==digest||evidence.cto?.verified!==true||
     evidence.owner?.verified!==true||evidence.qa?.verified!==true)return reject();
  const identities=[evidence.cto.principal,evidence.owner.principal,evidence.qa.principal];
  if(identities.some(x=>!valid(ROLE_ID,x))||new Set(identities).size!==identities.length)return reject();
  return Object.freeze({verified:true,digest,site:m.site,accountReference:m.accountReference,consentVersion:m.consentVersion});
 }catch{return reject();}
}
