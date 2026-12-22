'use strict';
// CI only: the browser's DEV origin is fulfilled from the localhost build
// and an in-memory account fixture. No request is passed to real DEV.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./serve-build.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const origin = 'https://dev.douhaoyu.cn';
const base = '/ceshi/api/auth/v1/chat-path';
const thread = '10000000-0000-4000-8000-000000000001';
const preview = '10000000-0000-4000-8000-000000000002';
const record = '10000000-0000-4000-8000-000000000003';
const event = '弄裂了借来的碟子';
const reaction = '想先道个歉';
(async()=>{
 const server=createServer('client/dist-account-freeform-qa');
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const port=server.address().port;
 let browser;
 try {
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(15000);
  let capture=false, writes=0, lists=0, conversations=0, turned=0, offered=null;
  const failures=[], browserErrors=[];
  page.on('pageerror',error=>browserErrors.push(error.message));
  page.on('requestfailed',req=>browserErrors.push(new URL(req.url()).pathname+': '+req.failure()?.errorText));
  await page.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url()), method=req.method();
   const send=(response,status=200)=>route.fulfill({status,json:response});
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith(base)){
    const data=method==='POST'?req.postDataJSON():null;
    if(url.pathname===base&&method==='GET'){
     lists++;
     return send({status:'signed-in',records:[],pendingRecords:writes?[{
      id:record,state:'pending',note:null,revision:1,summary:{event,response:reaction,followThrough:null}
     }]:[]});
    }
    if(url.pathname===base+'/preference'){
     if(method==='POST')capture=data.captureEnabled;
     return send({status:'ready',captureEnabled:capture});
    }
    if(url.pathname===base+'/turn/shown'&&data?.conversation===thread)return send({status:'shown'});
    if(url.pathname===base+'/turn'){
     if(data?.operation==='start'){conversations++;return send({status:'ready',conversation:thread});}
     if(data?.operation==='preview-shown'&&data.previewId===preview&&data.replyId===offered)return send({status:'preview-shown'});
     if(data?.operation==='accept-preview'&&data.previewId===preview&&data.replyId===offered){writes++;return send({status:'saved'});}
     if(data?.conversation===thread&&data?.requestId&&data?.text){
      turned++;
      if(data.consent!==capture)failures.push('wrong capture consent');
      if(capture)offered=data.requestId;
      return send({status:'complete',requestId:data.requestId,reply:'我在',...(capture?{pathPreview:{
       previewId:preview,replyId:data.requestId,conversation:thread,event,reaction,status:'unsaved'
      }}:{})});
     }
    }
    failures.push(method+' '+url.pathname);
    return send({status:'unexpected'},400);
   }
   if(method!=='GET'||url.pathname.startsWith('/api')||url.pathname.startsWith('/ceshi/'))return route.abort();
   const fixtureUrl=new URL('http://127.0.0.1:'+port);
   fixtureUrl.pathname=url.pathname; fixtureUrl.search=url.search;
   const response=await fetch(fixtureUrl,{redirect:'error'});
   const contentType=response.headers.get('content-type')??'application/octet-stream';
   return route.fulfill({status:response.status,contentType,body:Buffer.from(await response.arrayBuffer())});
  });
  await page.goto(origin+'/demo?rehearsal=account-path');
  const panel=page.getByTestId('account-freeform-panel');
  try { await panel.waitFor(); }
  catch (error) {
   const body=await page.locator('body').innerText({timeout:3000}).catch(()=>'(empty)');
   const browserSupport=await page.evaluate(()=>({secure:window.isSecureContext,generatedIds:typeof window.crypto?.randomUUID,origin:location.origin}));
   console.error('Flag-on rehearsal state:',{page:new URL(page.url()).pathname,browserSupport,body:body.slice(0,450),browserErrors:browserErrors.slice(0,8),conversations});
   throw error;
  }
  const setting=page.getByTestId('account-freeform-capture');
  await setting.getByText('允许整理路径（可选）',{exact:true}).waitFor();
  const input=page.getByTestId('account-freeform-input');
  const send=page.getByTestId('account-freeform-send');
  await input.fill('今天有点累，先聊聊，不用记。');
  await send.click();
  await page.getByTestId('account-freeform-reply').getByText('我在',{exact:true}).waitFor();
  assert.equal(await page.getByTestId('account-path-preview').count(),0);
  assert.equal(writes,0);
  await setting.click();
  await setting.getByText('整理路径：已开启',{exact:true}).waitFor();
  await input.fill('我把借来的碟子弄裂了，想先道个歉。');
  await send.click();
  await page.getByTestId('account-path-preview-event').getByText(event,{exact:true}).waitFor();
  assert.equal(writes,0,'preview must not save before confirmation');
  await page.getByTestId('account-path-preview-confirm').click();
  await page.getByText('已保存到待观察。',{exact:true}).waitFor();
  await page.getByTestId('account-path-preview-open').click();
  await page.getByRole('button',{name:'待观察（1 条）',exact:true}).click();
  await page.getByTestId('account-qa-path-entry').getByText(event,{exact:true}).click();
  await page.getByTestId('account-qa-record-'+record).getByText(reaction,{exact:true}).waitFor();
  assert.deepEqual({writes,lists,conversations,turned,failures},{writes:1,lists:1,conversations:1,turned:2,failures:[]});
  console.log('EF399_FREEFORM_BROWSER_PASS local fixture; capture off, explicit save, direct readback');
 } finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
