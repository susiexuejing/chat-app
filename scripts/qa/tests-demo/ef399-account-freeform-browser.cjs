'use strict';
// CI only: the browser's DEV origin is fulfilled from the localhost build
// and an in-memory account fixture. No request is passed to real DEV.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./serve-build.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const origin = 'https://dev.douhaoyu.cn';
const base = '/ceshi/api/auth/v1/chat-path';
const threadId = n => '20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const preview = '10000000-0000-4000-8000-000000000002';
const record = '10000000-0000-4000-8000-000000000003';
const firstEvent = '弄裂了借来的杯子';
const correctedEvent = '弄裂了借来的碟子';
const userNote = '下次想先直接道歉。';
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
  let thread=null, savedThread=null, event=firstEvent, note=null, revision=1, unlinked=false;
  const failures=[], browserErrors=[];
  const openingCodes=[401,403,404,503];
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
      id:record,state:'pending',note,revision,...(unlinked?{unlinked:true}:{}),summary:{event,response:reaction,followThrough:null}
     }]:[]});
    }
    if(url.pathname===base+'/note'&&data?.id===record&&data.revision===revision){
     note=data.note;revision++;return send({status:'updated',revision});
    }
    if(url.pathname===base+'/unlink'&&data?.id===record&&data.revision===revision&&!unlinked){
     unlinked=true;revision++;return send({status:'unlinked',revision});
    }
    if(url.pathname===base+'/preference'){
     if(method==='POST')capture=data.captureEnabled;
     return send({status:'ready',captureEnabled:capture});
    }
    if(url.pathname===base+'/turn/shown'&&data?.conversation===thread)return send({status:'shown'});
    if(url.pathname===base+'/turn'){
     if(data?.operation==='start'){
      const nextCode=openingCodes.shift();
      if(nextCode)return send({status:'fixture-block'},nextCode);
      thread=threadId(++conversations);return send({status:'ready',conversation:thread});
     }
     if(data?.operation==='preview-shown'&&data.previewId===preview&&data.replyId===offered)return send({status:'preview-shown'});
     if(data?.operation==='accept-preview'&&data.previewId===preview&&data.replyId===offered){writes++;savedThread=thread;return send({status:'saved'});}
     if(data?.conversation===thread&&data?.requestId&&data?.text){
      turned++;
      if(data.consent!==capture)failures.push('wrong capture consent');
      if(data.text==='刚说错了，不是杯子，是碟子。'){
       if(thread!==savedThread){failures.push('correction lost the original chat');return send({status:'not-current'},409);}
       event=correctedEvent;revision++;
       return send({status:'complete',requestId:data.requestId,reply:'明白，是碟子。'});
      }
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
  for(const notice of ['请先登录 DEV 测试账号，再回来重试。','这次请求未获允许，暂时无法开启聊天。','当前无法开启 DEV 自由聊天。','暂时没能开启对话，可以稍后重试。']){
   await page.getByText(notice,{exact:true}).waitFor();
   assert.equal(await send.isDisabled(),true);
   assert.equal(turned,0);
   assert.equal(writes,0);
   assert.equal(await input.inputValue(),'今天有点累，先聊聊，不用记。');
   await page.getByTestId('account-freeform-start-retry').click();
  }
  await send.click();
  await page.getByTestId('account-freeform-reply').getByText('我在',{exact:true}).waitFor();
  assert.equal(turned,1,'opening retries must preserve the draft and send it once');
  assert.equal(await page.getByTestId('account-path-preview').count(),0);
  assert.equal(writes,0);
  await setting.click();
  await setting.getByText('整理路径：已开启',{exact:true}).waitFor();
  await input.fill('我把借来的杯子弄裂了，想先道个歉。');
  await send.click();
  await page.getByTestId('account-path-preview-event').getByText(event,{exact:true}).waitFor();
  assert.equal(writes,0,'preview must not save before confirmation');
  await page.getByTestId('account-path-preview-confirm').click();
  await page.getByText('已保存到待观察。',{exact:true}).waitFor();
  await page.getByTestId('account-path-preview-open').click();
  await page.getByRole('button',{name:'待观察（1 条）',exact:true}).click();
  await page.getByTestId('account-qa-path-entry').getByText(event,{exact:true}).click();
  await page.getByTestId('account-qa-record-'+record).getByText(reaction,{exact:true}).waitFor();
  await page.getByTestId('account-qa-edit').click();
  await page.getByTestId('account-qa-note').fill(userNote);
  await page.getByTestId('account-qa-note-save').click();
  await page.getByText('已保存你的理解。',{exact:true}).waitFor();
  await page.getByTestId('account-qa-path-back').click();
  await page.getByTestId('account-qa-mode-back').click();
  await page.getByRole('button',{name:'返回聊天',exact:true}).click();
  try {
   await panel.waitFor();
   await panel.getByTestId('account-freeform-user').filter({hasText:'我把借来的杯子弄裂了，想先道个歉。'}).waitFor();
  } catch(error) {
   const view=await page.locator('body').innerText({timeout:3000}).catch(()=>'(empty)');
   const transcript=await panel.getByTestId('account-freeform-user').allTextContents();
   console.error('Return to chat rehearsal state:',{view:view.slice(0,450),transcript,conversations,turned,browserErrors:browserErrors.slice(0,8)});
   throw error;
  }
  await input.fill('刚说错了，不是杯子，是碟子。');
  await send.click();
  await page.getByTestId('account-freeform-reply').getByText('明白，是碟子。',{exact:true}).waitFor();
  assert.equal(event,correctedEvent);
  assert.equal(note,userNote);
  assert.deepEqual({writes,lists,conversations,turned,failures},{writes:1,lists:1,conversations:1,turned:3,failures:[]});
  const afterCorrection=page.getByTestId('account-freeform-new-chat');
  await afterCorrection.click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-testid="account-freeform-user"]').length===0);
  await page.getByText('整理路径：已开启',{exact:true}).waitFor();
  await page.getByTestId('account-freeform-input').fill('这是一段新的对话。');
  await page.waitForFunction(()=>{
   const b=document.querySelector('[data-testid="account-freeform-send"]');
   return b&&b.getAttribute('aria-disabled')!=='true'&&!b.disabled;
  });
  assert.equal(conversations,2);
  assert.equal(turned,3,'opening a new chat must not send a turn');
  assert.equal(writes,1);
  assert.equal(note,userNote);
  const openOwnPaths=async()=>{
   await page.getByTestId('nav-me').click();
   await page.getByTestId('mode-open').click();
  };
  await openOwnPaths();
  await page.getByTestId('account-qa-pending-open').click();
  await page.getByTestId('account-qa-path-entry').getByText(correctedEvent,{exact:true}).click();
  await page.getByTestId('account-qa-record-'+record).getByText(userNote,{exact:true}).waitFor();
  await page.getByTestId('account-qa-unlink').click();
  await page.getByTestId('account-qa-unlink-confirm').click();
  await page.getByText('已取消关联，原记录仍保留。',{exact:true}).waitFor();
  await page.reload();
  await openOwnPaths();
  await page.getByTestId('account-qa-unlinked-entry').click();
  const after=page.getByTestId('account-qa-record-'+record);
  await after.getByText(correctedEvent,{exact:true}).waitFor();
  await after.getByText(userNote,{exact:true}).waitFor();
  assert.equal(await after.getByTestId('account-qa-edit').count(),0);
  await page.getByTestId('account-qa-path-back').click();
  assert.equal(await page.getByTestId('account-qa-pending-open').count(),0);
  assert.equal(await page.getByTestId('account-qa-mode-open').count(),0);
  assert.equal(lists,3);
  assert.deepEqual(failures,[]);
  console.log('EF399_FREEFORM_BROWSER_PASS local fixture; capture off, explicit save, correction and retained unlinked path');
 } finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
