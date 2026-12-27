'use strict';
// Compiled DEV web app + in-memory account API only. Never sends to live DEV.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./serve-build.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const origin = 'https://dev.douhaoyu.cn';
const base = '/ceshi/api/auth/v1/chat-path';
const turns = [
  ['刚从外面回来，走了好一会儿。', '回来啦。'],
  ['其实就走到便利店。先随便聊聊，不用记。', '好，就随便聊聊。'],
];

(async () => {
  const server = createServer('client/dist-path-rehearsal');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch();
    for (const [entry, signedIn, available] of [['/', true, true], ['/chat', false, false], ['/', true, false]]) {
      const page = await browser.newPage({ viewport: {width:390,height:844}, serviceWorkers:'block' });
      page.setDefaultTimeout(15000);
      let started = 0;
      let count = 0;
      let pathReads = 0;
      let preferenceReads = 0;
      const shown = [];
      const errors = [];
      const thread = '20000000-0000-4000-8000-000000000001';
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const reply = (json, status = 200) => route.fulfill({status,json});
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/ceshi/api/auth/v1/session' && req.method()==='GET') {
          return signedIn ? reply({status:'signed-in'}) : reply({status:'login-required'},401);
        }
        if (url.pathname === base && req.method()==='GET') {
          pathReads++;
          return available ? reply({status:'signed-in',records:[]}) : reply({status:'not-found'},404);
        }
        if (url.pathname === base+'/preference' && req.method()==='GET') {
          preferenceReads++;
          return available ? reply({status:'ready',captureEnabled:false}) : reply({status:'not-found'},404);
        }
        if (url.pathname === base+'/turn/shown' && req.method()==='POST') {
          const data = req.postDataJSON();
          if (data.conversation!==thread || !data.requestId) errors.push('lost reply receipt');
          shown.push(data.requestId);
          return reply({status:'shown'});
        }
        if (url.pathname === base+'/turn' && req.method()==='POST') {
          const data = req.postDataJSON();
          if (data.operation==='start') {
            started++;
            return available ? reply({status:'ready',conversation:thread}) : reply({status:'not-found'},404);
          }
          const next = turns[count++];
          if (!signedIn || !next || data.conversation!==thread || data.text!==next[0] || data.consent!==false || shown.length!==count-1) {
            errors.push('unexpected turn or missing display acknowledgment');
            return reply({status:'unexpected'},400);
          }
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
      const panel = page.getByTestId('account-freeform-panel');
      await panel.getByRole('heading',{name:'EmotionFlow'}).waitFor();
      await panel.getByRole('button',{name:'对话列表'}).waitFor();
      assert.equal(await page.getByText('DEV 体验流程（真实 API）').count(),0);
      assert.equal(await page.getByText('开完会，最后那句话没人接。',{exact:false}).count(),0);
      assert.equal(await panel.getByTestId('account-freeform-reply').count(),0);
      const input = panel.getByTestId('account-freeform-input');
      const send = panel.getByTestId('account-freeform-send');
      if (!signedIn) {
        await panel.getByText('请先登录 DEV 测试账号，再回来重试。').waitFor();
        await input.fill('先留一句，不发送。');
        assert.equal(await send.isDisabled(), true);
        assert.equal(await input.inputValue(),'先留一句，不发送。');
        assert.equal(count,0);
        await panel.getByTestId('account-freeform-open-login').waitFor();
      } else if (!available) {
        await panel.getByText('聊天暂时不可用，消息未发送。').waitFor();
        await input.fill('先留一句，不发送。');
        assert.equal(await send.isDisabled(),true);
        assert.equal(count,0);
      } else {
        for (const [sent,received] of turns) {
          await input.fill(sent);
          await send.click();
          await panel.getByTestId('account-freeform-user').filter({hasText:sent}).waitFor();
          await panel.getByTestId('account-freeform-reply').filter({hasText:received}).waitFor();
        }
        await panel.getByText('正在确认上一条回复…').waitFor({state:'hidden'});
        assert.equal(count,2);
        assert.equal(shown.length,2);
      }
      if (!available) {
        assert.equal(await panel.getByTestId('account-freeform-capture').count(),0);
        assert.equal(preferenceReads,0, 'unavailable chat never probes optional capture settings');
      }
      assert.equal(started, signedIn ? 1 : 0);
      await page.getByRole('button',{name:'我的',exact:true}).click();
      if (signedIn) {
        await page.getByTestId('product-account-info').getByText('逗号鱼朋友').waitFor();
        assert.equal(await page.getByTestId('visual-open-existing-login').count(),0);
      } else {
        await page.getByTestId('visual-open-existing-login').waitFor();
        assert.equal(await page.getByTestId('product-account-info').count(),0);
      }
      await page.getByRole('button',{name:'我的模式',exact:true}).click();
      await page.getByTestId('account-qa-patterns-back').waitFor();
      if (signedIn) {
        await page.getByTestId('account-qa-load').waitFor();
      } else {
        assert.equal(await page.getByTestId('account-qa-load').count(),0);
        assert.equal(pathReads,0, 'signed-out mode page never reads account paths');
        assert.equal(await page.getByText('仅显示已授权 DEV 测试账号的记录，不会混入本地演示。').count(),0);
      }
      assert.deepEqual(errors,[]);
      console.log(entry+': fox chat, no legacy or fictional history, '+count+' isolated replies');
      await page.close();
    }
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
