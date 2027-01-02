// Produces an isolated two-file overlay from the verified currently deployed
// DEV account adapter. Does not modify, enable, or restart a live service.
import {createHash} from 'node:crypto';
import {lstat,readFile,realpath,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
const pins=Object.freeze({'runtime.mjs':'b8fa655b1e46994788a3d4825c05e30c0808a0aa','unix-http.mjs':'ed8406858f626a8817ba3952794b535a25695fee'});
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const once=(source,anchor,replacement)=>{if(source.split(anchor).length!==2)throw Error('DEV signed anchor changed');return source.replace(anchor,()=>replacement);};
const receipt='makeDevPilotCognitionFactory({enabled:true,auditSyntheticReceipt:';
const routeAnchor='const bounded=12288,';
const runtimeAnchor='    let closed=false;';
const independentUi=`    if (standing && env.EF427_DEV_PATTERN_UI==='1' && typeof resolvePathCredentials==='function') {
      try {
        const experiment=env.EF427_DEV_PATTERN_UI_EXPERIMENT;
        if(typeof experiment==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(experiment)){
          const {prepareDerivedPatternUi}=await import('../ef399-paired/account-path-dev/freeform-candidate/cognition-v02/derivedAccountRuntime.mjs');
          const transaction=async work=>{
            const connection=await db.connect();
            try{await connection.query('BEGIN');await connection.query("SET LOCAL lock_timeout='450ms'");const result=await work(connection);await connection.query('COMMIT');return result;}
            catch(error){try{await connection.query('ROLLBACK');}catch{}throw error;}finally{connection.release();}
          };
          const surface=await prepareDerivedPatternUi({enabled:true,environment:'DEV',db,transaction,dispatchExisting:accountDispatch,
            resolveExistingSession:raw=>resolvePathCredentials(readDevAccountCredentials(raw)??{}),
            independentUiScope:true,checkTheory:async()=>false,
            verifyFictionalSource:async(_tx,auth,source)=>auth.experiment_id===experiment&&source.account_id===auth.account_id});
          if(surface.ready===true)accountDispatch=surface.dispatch;
        }
      }catch{/* Existing signed history and quiz remain available. */}
    }
`;
export function patchReviewedAccountSource(name,source){
 if(name==='runtime.mjs'){
  if(!source.includes('prepareReadOnly(')||!source.includes('EF399_STANDING_GENERIC'))throw Error('existing account history missing');
  const updated=once(source,receipt,'makeDevPilotCognitionFactory({enabled:true,derivedReceiptEnabled:env.EF427_DEV_SHOWN_RECEIPT===\'1\',auditSyntheticReceipt:');
  return once(updated,runtimeAnchor,independentUi+runtimeAnchor);
 }
 if(name==='unix-http.mjs'){
  if(!source.includes("const BASE='/ceshi/api/auth/v1/'")||!source.includes("HOST='dev.douhaoyu.cn'"))throw Error('wrong ingress target');
  return once(source,routeAnchor,"if(process.env.EF_QUIZ_ACCOUNT_MODE==='standing-dev' && process.env.EF427_DEV_PATTERN_UI==='1') route.add('POST cognition-pattern');\n"+routeAnchor);
 }
 throw Error('unexpected account source');
}
export async function prepareAccountRuntime(source,output){
 const src=await realpath(source),target=resolve(output);
 if(src!=='/var/lib/ef396-standing-dev/server/src/quiz-public'||!/^\/tmp\/ef427-account-overlay-[A-Za-z0-9_-]+$/.test(target)||await realpath(dirname(target))!==dirname(target))throw Error('exact DEV source and new private output required');
 const entries=[];
 for(const [name,pin] of Object.entries(pins)){
  const path=join(src,name),st=await lstat(path);if(!st.isFile()||st.size>200000||await realpath(path)!==path)throw Error('invalid signed source');
  const b=await readFile(path);if(blob(b)!==pin)throw Error('pinned DEV source mismatch '+name);
  entries.push([name,patchReviewedAccountSource(name,b.toString('utf8'))]);
 }
 await mkdir(target,{mode:0o700});
 for(const [name,contents] of entries){await writeFile(join(target,name),contents,{mode:0o600,flag:'wx'});console.log(name,createHash('sha256').update(contents).digest('hex'));}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4)throw Error('source and private output required');
 await prepareAccountRuntime(process.argv[2],process.argv[3]);
}
