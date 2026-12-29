'use strict';
// Actual exported app; browser sees a fully intercepted DEV origin with fictional data.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createServer}=require('./serve-build.cjs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const origin='https://dev.douhaoyu.cn';
const base='/ceshi/api/auth/v1/chat-path';
const old='10000000-0000-4000-8000-000000000001',fresh='10000000-0000-4000-8000-000000000002';
const oldReq='20000000-0000-4000-8000-000000000001';
const lateText='后来回家了。',lateReply='哦。';
const oldText='昨晚下楼散了会儿步。',oldReply='回来啦。';
(async()=>{
 const server=createServer('client/dist-path-rehearsal');
 server.listen(0,'127.0.0.1');await once(server,'listening');
 let readOnly=false, startAllowed=true, rejectedStarts=0, resumeCount=0, freshSaved=null;
 let browser,completePending,storedLate=null,draftTitle=null,title='下班路上',started=0,errors=[],sends=[];
 const heldReply=new Promise(resolve=>{completePending=resolve;});
 const summary=()=>({conversation:old,title,updatedAt:'2026-12-28T01:12:00.000000Z'});
 const freshSummary=()=>({conversation:fresh,title:freshSaved.title,updatedAt:'2026-12-28T01:30:00.000000Z'});
 try{
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   const reply=(json,status=200)=>route.fulfill({status,json});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/ceshi/api/auth/v1/session')return reply({status:'signed-in'});
   if(url.pathname===base+'/preference'){errors.push('product chat must not fetch or change the path preference');return reply({status:'ready',captureEnabled:true});}
   if(url.pathname===base+'/turn/shown')return reply({status:'shown'});
   if(url.pathname===base+'/turn'){
    const data=req.postDataJSON();
    switch(data.operation){
     case 'latest': return reply({status:'latest',thread:freshSaved?freshSummary():summary()});
     case 'list': return reply({status:'history',items:freshSaved?[freshSummary(),summary()]:[summary()],next:null});
     case 'read':
      if(data.conversation===fresh&&freshSaved)return reply({status:'transcript',conversation:fresh,title:freshSaved.title,...(readOnly?{readOnly:true}:{}),items:[
       {role:'user',requestId:freshSaved.requestId,position:'6',content:freshSaved.text},
       {role:'assistant',requestId:freshSaved.requestId,position:'7',content:'收到。'},
      ],next:null});
      if(data.conversation!==old)break;
      return reply({status:'transcript',conversation:old,title,...(readOnly?{readOnly:true}:{}),items:data.after===null?
        [{role:'user',requestId:oldReq,position:'2',content:oldText}]:
        [{role:'assistant',requestId:oldReq,position:'3',content:oldReply},...(storedLate?[
          {role:'user',requestId:storedLate,position:'4',content:lateText},
          {role:'assistant',requestId:storedLate,position:'5',content:lateReply},
        ]:[])],next:data.after===null?'2':null});
     case 'resume':
      resumeCount+=1;
      if(readOnly){errors.push('resume must not run in read-only');return reply({status:'not-found'},404);}
      if(data.conversation!==old||data.through!==(storedLate??oldReq))break;
      return reply({status:'ready',conversation:old});
     case 'rename':
      if(data.conversation===fresh){
        draftTitle=data.title;
        return reply({status:'renamed',conversation:fresh,title:draftTitle});
      }
      if(data.conversation!==old)break;
      title=data.title;return reply({status:'renamed',conversation:old,title});
     case 'start': if(!startAllowed){rejectedStarts+=1;return reply({status:'not-found'},404);} started+=1;draftTitle=null;return reply({status:'ready',conversation:fresh});
     case undefined:
      sends.push(data);
      if(data.conversation===fresh){
       freshSaved={requestId:data.requestId,text:data.text,title:draftTitle??'下班路过面包店'};
       return reply({status:'complete',requestId:data.requestId,reply:'收到。'});
      }
      await heldReply;storedLate=data.requestId;return reply({status:'complete',requestId:data.requestId,reply:lateReply});
    }
    errors.push('unexpected history routing');return reply({status:'invalid-request'},400);
   }
   if(req.method()!=='GET'||url.pathname.startsWith('/api')||url.pathname.startsWith('/ceshi/')){
    errors.push('unexpected request '+url.pathname);return route.abort();
   }
   const local=new URL('http://127.0.0.1:'+server.address().port);local.pathname=url.pathname;
   const res=await fetch(local,{redirect:'error'});
   return route.fulfill({status:res.status,contentType:res.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await res.arrayBuffer())});
  });
  await page.goto(origin);
  const panel=page.getByTestId('account-freeform-panel');
  const heading=panel.getByTestId('account-freeform-title');
  await heading.getByText(title).or(panel.getByText(title,{exact:true})).first().waitFor();
  assert.deepEqual(await panel.getByTestId('account-freeform-user').allTextContents(),[oldText]);
  assert.deepEqual(await panel.getByTestId('account-freeform-reply').allTextContents(),[oldReply]);
  assert.equal(started,0);assert.equal(sends.length,0);
  const menu=panel.getByTestId('dev-chat-history');
  const drawer=panel.getByTestId('dev-chat-history-drawer');
  await menu.click();
  await drawer.waitFor();
  const drawerBox=await drawer.boundingBox(),panelBox=await panel.boundingBox();
  assert.ok(drawerBox&&panelBox&&Math.abs(drawerBox.x-panelBox.x)<2&&drawerBox.width<panelBox.width&&drawerBox.y===panelBox.y,'history overlays the left edge');
  const newChat=drawer.getByTestId('dev-chat-new');
  const currentRow=drawer.getByTestId('dev-chat-history-entry').filter({hasText:'下班路上'});
  await currentRow.waitFor();
  assert.equal(await newChat.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(167, 70, 27)');
  assert.equal(await currentRow.evaluate(node=>getComputedStyle(node.parentElement).backgroundColor),'rgb(248, 231, 213)');
  assert.equal(await currentRow.getByTestId("dev-chat-history-entry-icon").count(),1);
  await drawer.getByRole('button',{name:'下班路上',exact:true}).click();
  await drawer.waitFor({state:'hidden'});
  assert.deepEqual(await panel.getByTestId('account-freeform-reply').allTextContents(),[oldReply]);
  await menu.click();
  await drawer.getByRole('button',{name:'重命名 下班路上'}).click();
  await panel.getByTestId('account-freeform-rename-input').fill('散步以后');
  await panel.getByRole('button',{name:'保存',exact:true}).click();
  await panel.getByRole('button',{name:'散步以后',exact:true}).waitFor();
  assert.equal(await heading.textContent(),'散步以后');
  await panel.getByRole('button',{name:'＋ 新对话',exact:true}).click();
  await panel.getByText('新对话',{exact:true}).waitFor();
  assert.equal(await panel.getByTestId('account-freeform-user').count(),0);
  assert.equal(await panel.getByTestId('account-freeform-reply').count(),0);
  assert.equal(sends.length,0);
  await menu.click();
  await panel.getByRole('button',{name:'命名当前新对话',exact:true}).click();
  await panel.getByTestId('account-freeform-rename-input').fill('只是草稿');
  await panel.getByRole('button',{name:'保存',exact:true}).click();
  await panel.getByText('只是草稿',{exact:true}).waitFor();
  assert.equal(draftTitle,'只是草稿');
  assert.equal(await panel.getByRole('button',{name:'只是草稿',exact:true}).count(),0);
  await panel.getByRole('button',{name:'散步以后',exact:true}).click();
  await panel.getByTestId('account-freeform-reply').waitFor();
  assert.equal(await heading.textContent(),'散步以后');
  await page.reload();
  await panel.getByTestId('account-freeform-reply').waitFor();
  assert.equal(await heading.textContent(),'散步以后');
  assert.equal(await panel.getByText('允许整理路径（可选）',{exact:true}).count(),0);
  assert.equal(await panel.getByText('未确认整理设置，这次不会保存路径。',{exact:true}).count(),0);
  assert.equal(started,1);assert.deepEqual(errors,[]);
  await panel.getByTestId('account-freeform-input').fill(lateText);
  await panel.getByTestId('account-freeform-send').click();
  await panel.getByText('正在回复…',{exact:true}).waitFor();
  await menu.click();
  await panel.getByRole('button',{name:'＋ 新对话',exact:true}).click();
  await panel.getByText('新对话',{exact:true}).waitFor();
  assert.equal(await panel.getByTestId('account-freeform-reply').count(),0);
  await menu.click();
  const original=panel.getByRole('button',{name:'散步以后',exact:true});
  await original.waitFor();
  assert.equal(await original.isDisabled(),true);
  completePending();
  await original.click();
  await panel.getByTestId('account-freeform-reply').filter({hasText:lateReply}).waitFor();
  assert.deepEqual(await panel.getByTestId('account-freeform-user').allTextContents(),[oldText,lateText]);
  assert.equal(sends[0].conversation,old);
  assert.equal(sends[0].consent,false);
  assert.deepEqual(errors,[]);
  readOnly=true;
  const priorResume=resumeCount;
  await page.reload();
  await panel.getByTestId('account-freeform-reply').filter({hasText:oldReply}).waitFor();
  assert.equal(await panel.getByText('聊天暂不可用，你仍可以查看已保存的对话。',{exact:true}).count(),0);
  assert.deepEqual(await panel.getByTestId('account-freeform-reply').allTextContents(),[oldReply,lateReply]);
  await panel.getByTestId('account-freeform-input').fill('未发送的草稿');
  assert.equal(await panel.getByTestId('account-freeform-send').isDisabled(),true);
  assert.equal(await panel.getByText('暂不能发送。离开当前对话后，草稿不会保留。',{exact:true}).count(),0);
  await menu.click();
  await drawer.waitFor();
  assert.equal(await drawer.getByRole('button',{name:'＋ 新对话',exact:true}).isEnabled(),true);
  assert.equal(await drawer.getByRole('button',{name:'重命名 散步以后'}).count(),0);
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await menu.click();
  await drawer.getByRole('button',{name:'散步以后',exact:true}).click();
  await drawer.waitFor({state:'hidden'});
  assert.deepEqual(await panel.getByTestId('account-freeform-reply').allTextContents(),[oldReply,lateReply]);
  assert.equal(resumeCount,priorResume);
  assert.equal(sends.length,1);
  assert.deepEqual(errors,[]);
  startAllowed=false;
  await menu.click();
  await drawer.getByRole('button',{name:'＋ 新对话',exact:true}).click();
  await heading.getByText('新对话',{exact:true}).or(panel.getByRole('heading',{name:'新对话',exact:true})).first().waitFor();
  assert.equal(await panel.getByTestId('account-freeform-user').count(),0);
  assert.equal(await panel.getByTestId('account-freeform-reply').count(),0);
  assert.equal(await panel.getByTestId('account-freeform-send').isDisabled(),true);
  await menu.click();
  await drawer.getByRole('button',{name:'散步以后',exact:true}).waitFor();
  const retryNew=drawer.getByRole('button',{name:'＋ 新对话',exact:true});
  await retryNew.click();
  await panel.getByRole('heading',{name:'新对话',exact:true}).waitFor();
  await menu.click();
  await drawer.getByRole('button',{name:'散步以后',exact:true}).waitFor();
  assert.equal(rejectedStarts,2);
  assert.equal(sends.length,1);
  assert.equal(await panel.getByText('聊天暂时不可用，消息未发送。',{exact:true}).count(),0);
  assert.equal(await panel.getByTestId('account-freeform-start-retry').count(),0);
  assert.equal(await drawer.getByTestId('dev-chat-history-entry').filter({hasText:'新对话'}).count(),0);
  await drawer.getByRole('button',{name:'散步以后',exact:true}).click();
  await panel.getByTestId('account-freeform-reply').filter({hasText:oldReply}).waitFor();
  assert.equal(await panel.getByText('聊天暂不可用，你仍可以查看已保存的对话。',{exact:true}).count(),0);
  assert.deepEqual(await panel.getByTestId('account-freeform-reply').allTextContents(),[oldReply,lateReply]);
  startAllowed=true;
  await menu.click();
  await drawer.getByRole('button',{name:'＋ 新对话',exact:true}).click();
  await panel.getByText('新对话',{exact:true}).waitFor();
  assert.equal(await panel.getByTestId('account-freeform-user').count(),0);
  await panel.getByTestId('account-freeform-input').fill('只核对按钮，不发消息');
  // The blank title is immediate; the button must still wait for server readiness.
  await panel.getByTestId('account-freeform-send').click({trial:true});
  assert.equal(sends.length,1);
  assert.deepEqual(errors,[]);
  readOnly=false;
  await panel.getByTestId('account-freeform-input').fill('下班路过面包店，想起他家的黄油卷。');
  await panel.getByTestId('account-freeform-send').click();
  await panel.getByTestId('account-freeform-title').filter({hasText:'下班路过面包店'}).waitFor();
  assert.equal(sends.length,2);
  assert.equal(sends[1].consent,false);
  await menu.click();
  await drawer.getByRole('button',{name:'下班路过面包店',exact:true}).waitFor();
  readOnly=true;
  await page.reload();
  await panel.getByTestId('account-freeform-title').filter({hasText:'下班路过面包店'}).waitFor();
  assert.deepEqual(errors,[]);
  await page.getByRole('button',{name:'我的',exact:true}).click();
  const mode=page.getByTestId('mode-open'),logout=page.getByTestId('product-logout');
  await mode.waitFor(); await logout.waitFor();
  assert.equal(await mode.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(248, 239, 229)');
  assert.equal(await logout.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await mode.isEnabled(),true);
  assert.equal(await logout.isEnabled(),true);
  console.log('DEV root (local bundle): owner’s latest restored, rename/draft naming/empty exclusion, fresh start and late reply isolation, reopen and refresh preserve the original history');
 }finally{completePending?.();await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(err=>{console.error(err);process.exitCode=1;});
