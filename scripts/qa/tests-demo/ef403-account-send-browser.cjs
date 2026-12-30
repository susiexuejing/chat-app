'use strict';
// Compiled app at its actual root URL. Every browser request is fulfilled locally.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createServer}=require('./serve-build.cjs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const origin='https://dev.douhaoyu.cn';
const base='/ceshi/api/auth/v1/chat-path';
const thread='20000000-0000-4000-8000-000000000001';
const inputText='今天下楼散了会儿步。';
const raw='嗯。';
async function verifyFailure(httpStatus){
 const server=createServer('client/dist-path-rehearsal');
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 let browser,finishFirst;
 let calls=[],shown=[],violations=[];
 const first=new Promise(resolve=>{finishFirst=resolve;});
 try {
  browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM?{executablePath:process.env.PLAYWRIGHT_CHROMIUM,args:['--no-sandbox']}:{});
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  await page.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url());
   const reply=(json,status=200)=>route.fulfill({status,json});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/ceshi/api/auth/v1/session')return reply({status:'signed-in'});
   if(url.pathname===base+'/preference')return reply({status:'ready',captureEnabled:false});
   if(url.pathname===base+'/turn/shown'){shown.push(req.postDataJSON());return reply({status:'shown'});}
   if(url.pathname===base+'/turn'){
    const data=req.postDataJSON();
    if(data.operation==='latest')return reply({status:'latest',thread:null});
    if(data.operation==='start')return reply({status:'ready',conversation:thread});
    if(data.operation==='read'&&calls.length===2){
     return reply({status:'transcript',conversation:thread,title:'散步',next:null,items:[
      {role:'user',position:'1',requestId:calls[1].requestId,content:inputText},
      {role:'assistant',position:'2',requestId:calls[1].requestId,content:raw},
     ]});
    }
    calls.push(data);
    if(data.conversation!==thread||data.consent!==false)violations.push(data);
    if(calls.length===1){await first;return reply({status:httpStatus===403?'not-permitted':httpStatus===404?'not-found':'try-again'},httpStatus);}
    if(calls.length===2)return reply({status:'complete',requestId:data.requestId,reply:raw});
    violations.push(data);return reply({status:'unexpected'},400);
   }
   if(req.method()!=='GET'||url.pathname.startsWith('/api')||url.pathname.startsWith('/ceshi/')){
    violations.push({pathname:url.pathname});return route.abort();
   }
   const local=new URL('http://127.0.0.1:'+server.address().port);
   local.pathname=url.pathname;
   const res=await fetch(local,{redirect:'error'});
   return route.fulfill({status:res.status,contentType:res.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await res.arrayBuffer())});
  });
  await page.goto(origin);
  const start=page.getByRole('button',{name:'开始聊天',exact:true});
  await start.click();
  const panel=page.getByTestId('account-freeform-panel');
  const input=panel.getByTestId('account-freeform-input');
  const send=panel.getByTestId('account-freeform-send');
  await input.waitFor();
  assert.equal(await input.getAttribute('placeholder'),'说不清也没关系，说一句就行。');
  assert.equal(await send.isDisabled(),true);
  await input.fill(inputText);
  await input.dispatchEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true,bubbles:true});
  assert.equal(calls.length,0);
  await send.click();
  await panel.getByText('正在回复…',{exact:true}).waitFor();
  const user=panel.getByTestId('account-freeform-user');
  const replies=panel.getByTestId('account-freeform-reply');
  assert.deepEqual(await user.allTextContents(),[inputText]);
  assert.equal(await replies.count(),0);
  assert.equal(await send.isDisabled(),true);
  finishFirst();
  await panel.getByTestId('account-freeform-retry-send').waitFor();
  assert.equal(calls.length,1);
  assert.deepEqual(await user.allTextContents(),[inputText]);
  await panel.getByTestId('account-freeform-retry-send').click();
  await replies.waitFor();
  await panel.getByText('正在确认上一条回复…').waitFor({state:'hidden'});
  assert.deepEqual(await replies.allTextContents(),[raw]);
  assert.deepEqual(await user.allTextContents(),[inputText]);
  assert.equal(calls.length,2);
  assert.equal(calls[0].text,calls[1].text);
  assert.notEqual(calls[0].requestId,calls[1].requestId);
  assert.deepEqual(shown,[{requestId:calls[1].requestId,conversation:thread}]);
  assert.deepEqual(violations,[]);
  console.log('DEV root (isolated HTTP '+httpStatus+'): composer/IME/single bubble/manual retry/short exact reply passed');
 }finally{finishFirst?.();await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
(async()=>{for(const status of [503,403,404])await verifyFailure(status);})().catch(error=>{console.error(error);process.exitCode=1;});
