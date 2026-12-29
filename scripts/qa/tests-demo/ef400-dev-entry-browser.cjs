'use strict';
// Compiled DEV web app + in-memory account API only. Never sends to live DEV.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./serve-build.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const origin = 'https://dev.douhaoyu.cn';
const base = '/ceshi/api/auth/v1/chat-path';
const ownerA = '逗号鱼 · F-A1B2C3D4';
const ownerB = '逗号鱼 · F-BA987654';
const turns = [
  ['刚从外面回来，走了好一会儿。', '回来啦。'],
  ['其实就走到便利店。先随便聊聊，不用记。', '好，就随便聊聊。'],
];

(async () => {
  const server = createServer('client/dist-path-rehearsal');
  const accountBuild = process.env.EF401_ACCOUNT_FIXTURE_BUILD;
  const accountServer = accountBuild ? createServer(accountBuild, '/ceshi') : null;
  const listen = async service => {
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
  };
  await listen(server);
  if (accountServer) await listen(accountServer);
  let browser;
  try {
    browser = await chromium.launch();
    for (const [entry, initialSignedIn, chatAvailable] of [['/', true, true], ['/chat', false, false], ['/', true, false]]) {
      const page = await browser.newPage({ viewport: {width:390,height:844}, serviceWorkers:'block' });
      page.setDefaultTimeout(15000);
      let signedIn = initialSignedIn;
      let displayName = ownerA;
      let started = 0;
      let preferenceReads = 0;
      let pathReads = 0;
      const loginHits = [];
      let count = 0;
      const persisted = [];
      const shown = [];
      const errors = [];
      const thread = '20000000-0000-4000-8000-000000000001';
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const reply = (json, status = 200) => route.fulfill({status,json});
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/ceshi/api/auth/v1/session' && req.method() === 'GET') {
          return signedIn ? reply({status:'signed-in',displayName}) : reply({status:'login-required'},401);
        }
        if (url.pathname === '/ceshi/api/auth/v1/logout' && req.method() === 'POST') {
          signedIn = false;
          return reply({status:'signed-out'});
        }
        if (url.pathname === '/ceshi/login/' && req.method() === 'GET') {
          loginHits.push(url.search);
          if (!accountServer) return reply({stub:'existing login surface'});
        }
        if (accountServer && req.method() === 'GET' && url.pathname.startsWith('/ceshi/') && !url.pathname.startsWith('/ceshi/api/')) {
          const asset = url.pathname === '/ceshi/login/' ? '/ceshi/' : url.pathname;
          const resp = await fetch('http://127.0.0.1:'+accountServer.address().port+asset, {redirect:'error'});
          return route.fulfill({status:resp.status,contentType:resp.headers.get('content-type') || 'application/octet-stream',body:Buffer.from(await resp.arrayBuffer())});
        }
        if (url.pathname === base && req.method()==='GET') {
          pathReads++;
          return signedIn ? reply({status:'signed-in',records:[]}) : reply({status:'login-required'},401);
        }
        if (url.pathname === base+'/preference' && req.method()==='GET') {
          preferenceReads++;
          return signedIn ? reply({status:'ready',captureEnabled:false}) : reply({status:'login-required'},401);
        }
        if (url.pathname === base+'/turn/shown' && req.method()==='POST') {
          const data = req.postDataJSON();
          if (data.conversation!==thread || !data.requestId) errors.push('lost reply receipt');
          shown.push(data.requestId);
          return reply({status:'shown'});
        }
        if (url.pathname === base+'/turn' && req.method()==='POST') {
          const data = req.postDataJSON();
          if (data.operation==='latest') {
            return signedIn ? reply({status:'latest',thread:null}) : reply({status:'login-required'},401);
          }
          if (data.operation==='start') {
            started++;
            return signedIn ? (chatAvailable ? reply({status:'ready',conversation:thread}) : reply({status:'not-found'},404)) : reply({status:'login-required'},401);
          }
          if (data.operation==='list') {
            return signedIn ? reply({status:'history',items:[],next:null}) : reply({status:'login-required'},401);
          }
          if (data.operation==='read') {
            if (!signedIn || data.conversation!==thread || data.after!==null || !persisted.length) return reply({status:'not-found'},404);
            return reply({status:'transcript',conversation:thread,title:'刚从外面回来',items:persisted,next:null});
          }
          const next = turns[count++];
          if (!signedIn || !next || data.conversation!==thread || data.text!==next[0] || data.consent!==false || shown.length!==count-1) {
            errors.push('unexpected turn or missing display acknowledgment');
            return reply({status:'unexpected'},400);
          }
          persisted.push(
            {role:'user',requestId:data.requestId,position:String(persisted.length+1),content:next[0]},
            {role:'assistant',requestId:data.requestId,position:String(persisted.length+2),content:next[1]},
          );
          return reply({status:'complete',requestId:data.requestId,reply:next[1]});
        }
        if (req.method()!=='GET'||url.pathname.startsWith('/api')||url.pathname.startsWith('/ceshi/')) {
          errors.push('unexpected backend request: '+url.pathname);
          return route.abort();
        }
        const local = new URL('http://127.0.0.1:'+server.address().port);
        local.pathname = url.pathname;
        const resp = await fetch(local, {redirect:'error'});
        return route.fulfill({status:resp.status,contentType:resp.headers.get('content-type') || 'application/octet-stream',body:Buffer.from(await resp.arrayBuffer())});
      });
      await page.goto(origin+entry);
      await page.getByRole('heading',{name:'DOUHAOYUY'}).waitFor();
      const panel = page.getByTestId('account-freeform-panel');
      assert.equal(await page.getByText('DEV 体验流程（真实 API）').count(),0);
      assert.equal(await page.getByText('开完会，最后那句话没人接。',{exact:false}).count(),0);
      assert.equal(await panel.getByTestId('account-freeform-reply').count(),0);
      const input = panel.getByTestId('account-freeform-input');
      const send = panel.getByTestId('account-freeform-send');
      if (!signedIn) {
        await page.getByRole('button',{name:'登录开始聊天'}).waitFor();
        assert.equal(await input.count(), 0);
        assert.equal(await page.getByTestId('dev-chat-history').count(), 0);
        await page.getByTestId('nav-me').click();
        await page.getByTestId('mode-open').click();
        await page.getByText('先去登录／注册，然后才能看到你的模式。').waitFor();
        await page.getByTestId('account-qa-patterns-back').click();
        await page.getByTestId('visual-open-existing-login').click();
        await page.waitForURL(origin+'/ceshi/login/?entry=me');
        assert.deepEqual(loginHits,['?entry=me']);
        if (accountServer) await page.getByRole('button',{name:'返回我的',exact:true}).click();
        else await page.goto(origin+'/?view=me');
        await page.getByRole('heading',{name:'我的',exact:true}).waitFor();
        await page.getByTestId('nav-chat').click();
        await page.getByTestId('product-login').click();
        await page.waitForURL(origin+'/ceshi/login/?entry=chat');
        assert.deepEqual(loginHits,['?entry=me','?entry=chat']);
        if (accountServer) {
          await page.getByRole('button',{name:'返回聊天',exact:true}).click();
          await page.waitForURL(origin+'/');
          await page.getByRole('button',{name:'登录开始聊天'}).waitFor();
          assert.equal(await page.getByRole('heading',{name:'我的',exact:true}).count(),0);
        }
        assert.equal(count,0);
        assert.equal(pathReads,0,'guest mode must not query own paths');
      } else if (!chatAvailable) {
        await page.getByRole('button',{name:'开始聊天',exact:true}).click();
        await panel.getByRole('heading',{name:'新对话',exact:true}).waitFor();
        assert.equal(await panel.getByText('聊天暂时不可用，消息未发送。',{exact:true}).count(),0);
        assert.equal(await panel.getByTestId('account-freeform-start-retry').count(),0);
        await panel.getByRole('button',{name:'对话列表',exact:true}).click();
        await panel.getByTestId('dev-chat-new').waitFor();
        await panel.getByRole('button',{name:'关闭聊天记录',exact:true}).click();
        await input.fill('只输入，不发送。');
        assert.equal(await send.isDisabled(),true);
        assert.equal(await panel.getByTestId('account-freeform-capture').count(),0);
        assert.equal(preferenceReads,0,'unavailable chat must not probe optional capture settings');
        assert.equal(count,0);
      } else {
        await page.getByRole('button',{name:'开始聊天',exact:true}).waitFor();
        assert.equal(await input.count(), 0);
        assert.equal(started,0);
        await page.getByTestId('nav-me').click();
        await page.getByTestId('product-account-info').getByText(ownerA,{exact:true}).waitFor();
        assert.equal(await page.getByTestId('visual-open-existing-login').count(),0);
        await page.getByTestId('nav-chat').click();
        await page.getByRole('button',{name:'开始聊天',exact:true}).click();
        const historyButton = panel.getByRole('button',{name:'对话列表'});
        await historyButton.waitFor();
        const header = panel.getByTestId('account-freeform-header');
        const title = header.getByRole('heading',{name:'新对话',exact:true});
        const wordmark = header.getByTestId('account-freeform-wordmark');
        const disclaimer = panel.getByTestId('account-freeform-disclaimer');
        assert.equal(await header.getByTestId('account-freeform-disclaimer').count(),0);
        await title.waitFor();
        await wordmark.waitFor();
        await disclaimer.waitFor();
        assert.equal(await wordmark.textContent(),'DOUHAOYUY');
        assert.equal(await disclaimer.textContent(),'AI 陪伴 · 非诊断 ⓘ');
        for (const width of [320,390]) {
          await page.setViewportSize({width,height:844});
          const [titleSize,wordmarkSize,menuBox,headerBox,disclaimerBox,inputBox,wordmarkBox] = await Promise.all([
            title.evaluate(node=>parseFloat(getComputedStyle(node).fontSize)),
            wordmark.evaluate(node=>parseFloat(getComputedStyle(node).fontSize)),
            historyButton.boundingBox(),header.boundingBox(),disclaimer.boundingBox(),input.boundingBox(),wordmark.boundingBox(),
          ]);
          assert(titleSize>wordmarkSize && titleSize>=20,'the conversation title leads the brand visually');
          assert(wordmarkSize<=15,'wordmark should stay compact on narrow screens');
          assert(wordmarkBox && wordmarkBox.x>headerBox.x+headerBox.width/2 &&
            Math.abs(headerBox.x+headerBox.width-wordmarkBox.x-wordmarkBox.width-16)<=2,
            'fish and wordmark sit on the upper right');
          assert(menuBox.width>=44&&menuBox.height>=44,'menu keeps its tap target');
          assert(headerBox.height<=92,'product header takes only two compact rows');
          assert(disclaimerBox.y>=inputBox.y+inputBox.height && disclaimerBox.y-inputBox.y-inputBox.height<=12,
            'disclaimer is directly below the composer');
        }
        for (const [sent,received] of turns) {
          await input.fill(sent);
          await send.click();
          await panel.getByTestId('account-freeform-user').filter({hasText:sent}).waitFor();
          await panel.getByTestId('account-freeform-reply').filter({hasText:received}).waitFor();
        }
        await panel.getByText('正在确认上一条回复…').waitFor({state:'hidden'});
        await header.getByRole('heading',{name:'刚从外面回来',exact:true}).waitFor();
        assert.equal(count,2);
        assert.equal(shown.length,2);
        await page.getByTestId('nav-me').click();
        await page.getByTestId('product-logout').click();
        await page.getByRole('button',{name:'登录开始聊天'}).waitFor();
        assert.equal(await input.count(), 0);
        assert.equal(await panel.count(),0);
        await page.getByTestId('nav-me').click();
        assert.equal(await page.getByText(ownerA,{exact:true}).count(),0);
        assert.equal(await page.getByTestId('product-account-info').count(),0);
        // Same browser context, simulated later sign-in as a different account.
        displayName = ownerB;
        signedIn = true;
        await page.reload();
        await page.getByRole('button',{name:'开始聊天',exact:true}).waitFor();
        await page.getByTestId('nav-me').click();
        await page.getByTestId('product-account-info').getByText(ownerB,{exact:true}).waitFor();
        assert.equal(await page.getByText(ownerA,{exact:true}).count(),0);
      }
      assert.equal(started,initialSignedIn?1:0);
      assert.deepEqual(errors,[]);
      console.log(entry+': DOUHAOYUY entry state, no legacy or fictional history, '+count+' isolated replies');
      await page.close();
    }
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
    if (accountServer) await new Promise(resolve=>accountServer.close(resolve));
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
