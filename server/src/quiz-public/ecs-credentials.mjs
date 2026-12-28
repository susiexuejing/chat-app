// Dedicated DEV quiz ECS role only. Keep temporary values in memory and do
// not log them. No proxy, redirect, fallback roles, or public deployment.
const endpoint='http://100.100.100.200/latest';
const role='ef397-dev-ecs-sms';
export async function getEcsSmsCredentials(request=fetch,now=Date.now){
  const read=async(path,options={})=>{
    const r=await request(endpoint+path,{...options,redirect:'error',signal:AbortSignal.timeout(2500)});
    if(!r?.ok||r.redirected)throw new Error('DEV SMS role unavailable');
    return r;
  };
  try{
    const metadataToken=(await (await read('/api/token',{
      method:'PUT',headers:{'X-aliyun-ecs-metadata-token-ttl-seconds':'60'},
    })).text()).trim();
    if(!metadataToken||metadataToken.length>4096||/[\r\n]/.test(metadataToken))throw new Error();
    const options={headers:{'X-aliyun-ecs-metadata-token':metadataToken}};
    const base='/meta-data/ram/security-credentials/';
    if((await(await read(base,options)).text()).trim()!==role)throw new Error();
    const data=await(await read(base+role,options)).json();
    const expiresAt=Date.parse(data.Expiration),t=now();
    const required=['AccessKeyId','AccessKeySecret','SecurityToken'];
    if(data.Code!=='Success'||!Number.isSafeInteger(t)||!Number.isSafeInteger(expiresAt)||expiresAt-t<=120000||
       required.some(k=>typeof data[k]!=='string'||!data[k].trim()))throw new Error();
    const {AccessKeyId:keyId,AccessKeySecret:keySecret,SecurityToken:token}=data;
    return {keyId,keySecret,token,expiresAt};
  }catch{throw new Error('DEV SMS role credentials unavailable or expired');}
}
