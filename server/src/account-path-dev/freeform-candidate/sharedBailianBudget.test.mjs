import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {guardedDispatch}=Number(process.versions.node.split('.')[0])>=24
  ? await import('../../ef399GuardedDispatch.ts')
  : await (await import('tsx/esm/api')).tsImport('../../ef399GuardedDispatch.ts',import.meta.url);
const {reserveOnExistingBook,readyExistingBook}=Number(process.versions.node.split('.')[0])>=24
  ? await import('../../ef399RuntimeLedger.ts')
  : await (await import('tsx/esm/api')).tsImport('../../ef399RuntimeLedger.ts',import.meta.url);
import {createStandingGuardedBailian} from './standingGuardedBailian.mjs';
const now=Date.parse('2026-12-20T03:25Z');
const signal=new AbortController().signal;
const endpoint='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const fake=()=>new Response('data: {"choices":[{"delta":{"content":"嗯。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
test('main and account route share one cumulative budget for both action orders',async()=>{
 for(const order of [['main','account'],['account','main']]){
   const dir=await mkdtemp(join(tmpdir(),'ef399-shared-budget-'));
   try{
     const book=join(dir,'day.jsonl');
     await writeFile(book,'{"day":"2026-12-20","baseline":9400000,"cap":10000000}\n',{mode:0o600});
     const initial=await readFile(book,'utf8');
     assert.equal(readyExistingBook(book,'2026-12-20',400000,process.getuid()),true);
     assert.equal(readyExistingBook(book,'2026-12-21',400000,process.getuid()),false);
     assert.equal(await readFile(book,'utf8'),initial);
     const sent=[];
     const configuration=owner=>({enabled:true,environment:'development',owner,now:()=>now,approvedUntil:now+30000,
       dedicatedCredential:'dedicated-fixture',ordinaryCredential:'ordinary-fixture',
       verifiedWorstMicroYuan:()=>400000,reserve:async entry=>reserveOnExistingBook(book,entry,process.getuid())});
     const configs={main:configuration('main'),account:configuration('account')};
     const sendAccount=createStandingGuardedBailian({enabled:true,guardedDispatch,resolveApproval:async()=>({owner:'account',config:configs.account}),
       revalidate:async()=>true,dispatch:async()=>{sent.push('account');return fake();}});
     for(const name of order){
       if(name==='account')await sendAccount({signal,text:'随便说说',history:[],requestId:'account-turn',verifiedSession:{}});
       else await guardedDispatch({signal,owner:'main',approvedUntil:now+30000,requestId:'main-turn'},
         endpoint,JSON.stringify({model:'qwen3.6-plus',stream:true,enable_thinking:false,max_tokens:160,messages:[{role:'user',content:'你好'}]}),
         configs.main,async()=>{sent.push('main');return fake();});
     }
     assert.deepEqual(sent,[order[0]]);
     const records=(await readFile(book,'utf8')).trim().split('\n').map(x=>JSON.parse(x));
     assert.equal(records.length,2);
     assert.equal(readyExistingBook(book,'2026-12-20',400000,process.getuid()),false);
     assert.equal(records[0].baseline+records[1].worst,9800000);
   }finally{await rm(dir,{recursive:true,force:true});}
 }
});
