const assert = require('node:assert/strict');
const { mkdir, stat } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PREVIEW_PLAYWRIGHT || 'playwright');

(async () => {
  const root = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:8080/demo?preview=ef404');
  const integrated = process.env.PREVIEW_PRODUCT_INTEGRATION === '1';
  const staticDir = process.env.PREVIEW_STATIC_DIR && path.resolve(process.env.PREVIEW_STATIC_DIR);
  if (integrated && !staticDir) throw new Error('Product integration uses an isolated, fully intercepted bundle');
  const browser = await chromium.launch({ ...(process.env.PREVIEW_CHROMIUM ? { executablePath: process.env.PREVIEW_CHROMIUM } : {}), args:['--no-sandbox'] });
  try {
    const output = process.env.PREVIEW_SCREENSHOTS;
    if (output) await mkdir(output,{recursive:true});
    const page = await browser.newPage({ viewport:{width:390,height:920},deviceScaleFactor:2,timezoneId:'Asia/Shanghai' });
    const errors=[], escaped=[], api=[];
    let signedIn=false;
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/*', async route=>{
      const url=new URL(route.request().url());
      if (url.origin !== root.origin) { escaped.push(url.origin); return route.abort(); }
      if (integrated && url.pathname === '/ceshi/api/auth/v1/session' && route.request().method() === 'GET') {
        return route.fulfill(signedIn ? {json:{status:'signed-in',displayName:'逗号鱼 · F-A1B2C3D4'}} : {status:401,json:{status:'login-required'}});
      }
      if (integrated && url.pathname === '/ceshi/api/auth/v1/chat-path' && route.request().method() === 'GET') {
        return route.fulfill({json:{status:'signed-in',records:[]}});
      }
      if (integrated && url.pathname === '/ceshi/api/auth/v1/chat-path/turn' && route.request().method() === 'POST' && route.request().postDataJSON()?.operation === 'latest') {
        return route.fulfill({json:{status:'latest',thread:null}});
      }
      if (url.pathname.includes('/api/')) { api.push(url.pathname); return route.abort(); }
      if (staticDir) {
        const local = path.resolve(staticDir, (url.pathname === root.pathname || url.pathname === '/') ? 'index.html' : '.' + url.pathname);
        if (local.startsWith(staticDir + path.sep) && await stat(local).then(s => s.isFile(), () => false)) {
          const type = {'.js':'application/javascript','.css':'text/css','.html':'text/html','.ttf':'font/ttf','.png':'image/png'}[path.extname(local)];
          return route.fulfill({path:local, ...(type && {contentType:type})});
        }
        return route.fulfill({status:404,body:'Not in preview'});
      }
      return route.continue();
    });
    const button = label => page.getByRole('button',{name:label,exact:true});
    const title = label => page.getByRole('heading',{name:label,exact:true});
    const exact = label => page.getByText(label,{exact:true});
    const photo = async (file) => { if (output) await page.screenshot({path:path.join(output,file),animations:'disabled'}); };
    await page.clock.setFixedTime(new Date('2026-12-29T11:00:00.000Z'));
    await page.goto(root.href);
    if (integrated) await page.getByTestId('nav-me').click();
    await button('我的模式').click();
    if (integrated) {
      await exact('先去登录／注册，然后才能看到你的模式。').waitFor();
      assert.equal(await page.getByTestId('mode-facts').count(),0);
      signedIn=true;
      const normalHome=new URL(root); normalHome.search='';
      await page.goto(normalHome.href);
      await page.getByTestId('nav-me').click();
      await exact('逗号鱼 · F-A1B2C3D4').waitFor();
      await button('我的模式').click();
      await exact('你现在还没有产生任何模式哦，尝试去聊天，看看你的模式吧。').waitFor();
      assert.equal(await page.getByTestId('mode-facts').count(),0);
      await page.goto(root.href);
      await page.getByTestId('nav-me').click();
      await button('我的模式').click();
      await exact('测试数据').waitFor();
      assert.equal(await exact('模式交互体验').count(),0);
      assert.equal(await exact('虚构示例 · 不保存到账号').count(),0);
    }
    await title('我的模式').waitFor();
    await photo('01-我的模式.png');

    if (!integrated) {
    await button('未登录').click();
    await exact('先去登录／注册，然后才能看到你的模式。').waitFor();
    assert.equal(await page.getByTestId('mode-facts').count(),0);
    await button('无模式').click();
    await exact('你现在还没有产生任何模式哦，尝试去聊天，看看你的模式吧。').waitFor();
    await button('无路径').click();
    await page.getByTestId('mode-empty').click();
    await exact('这个模式还没有路径。').waitFor();
    await button('返回').click();
    await button('有模式').click();
    }
    await page.getByTestId('mode-facts').click();
    await title('事情没说清时，会先怪自己').waitFor();
    await photo('02-模式详情.png');
    assert.deepEqual(await page.getByTestId(/^path-discussion/).allTextContents().then(items=>items.map(x=>x.match(/2026年12月\d+日/)[0])),['2026年12月27日','2026年12月22日','2026年12月16日']);
    await page.getByTestId('path-discussion-1').click();
    await exact('这次想试着把实际发生的事和对它的解释分开，再决定要不要补说。').waitFor();
    await page.getByTestId('path-discussion-1').click();

    await button('编辑').click();
    await photo('03-编辑模式.png');
    const name = page.getByRole('textbox',{name:'模式名称'});
    await name.fill('  ');
    assert.equal(await button('保存').isEnabled(),false);
    await name.fill('不应保存');
    await button('取消').click();
    await title('事情没说清时，会先怪自己').waitFor();
    await button('编辑').click();
    await name.fill('  把事实和猜测分开一点  ');
    await button('保存').click();
    await title('把事实和猜测分开一点').waitFor();
    assert.equal(await page.getByTestId(/^path-discussion/).count(),3);
    await exact('观察中').waitFor();
    await button('编辑').click();
    await name.fill('事情没说清时，会先怪自己');
    await button('保存').click();

    await button('开始练习').click();
    await title('今天的练习').waitFor();
    await exact('1. 写下你看到或听到的一件事。').waitFor();
    const note = page.getByRole('textbox',{name:'今天你做了什么？'});
    await note.fill('   ');
    assert.equal(await button('保存记录').isEnabled(),false);
    await note.fill('虚构草稿，不保存。');
    await button('返回').click();
    assert.equal(await page.getByTestId(/^path-practice/).count(),0);
    await button('记录今天').click();
    await note.fill('虚构草稿，不保存。');
    await button('先不记').click();
    assert.equal(await page.getByTestId(/^path-practice/).count(),0);
    await button('记录今天').click();
    const record='先写下了一个事实，再写下一个还不确定的猜测。';
    await note.fill(record);
    await title('今天的练习').click();
    await photo('04-今天的练习.png');
    await button('保存记录').click();
    await exact('✓ 已保存到这个模式的路径').waitFor();
    await exact(record).waitFor();
    assert.match(await page.getByTestId(/^path-/).first().textContent(),/2026年12月29日.*练习记录/);
    assert.equal(await page.getByTestId(/^path-discussion/).count(),3);
    await photo('05-保存后回到模式.png');
    await page.clock.setFixedTime(new Date('2026-12-30T11:00:00.000Z'));
    await button('记录今天').click();
    await note.fill('第二天先停一下，再去问了一个具体问题。');
    await button('保存记录').click();
    assert.match(await page.getByTestId(/^path-/).first().textContent(),/2026年12月30日/);
    assert.equal(await page.getByTestId(/^path-practice/).count(),2);
    await button('暂停练习').click();
    await exact('观察中').waitFor();
    assert.equal(await page.getByTestId(/^path-practice/).count(),2);
    await button('返回').click();
    await exact('事情没说清时，会先怪自己').waitFor();
    if (integrated) {
      await page.getByTestId('mode-facts').click();
      assert.equal(await page.getByTestId(/^path-practice/).count(),2);
      await button('返回').click();
    }
    await page.getByTestId('mode-pause').click();
    await exact('给自己留一分钟').waitFor();
    assert.equal(await page.getByTestId(/^path-practice/).count(),0);
    if (integrated) {
      await button('返回').click();
      await page.getByTestId('mode-facts').waitFor();
      await button('返回我的').click();
      await title('我的').waitFor();
      await button('我的模式').waitFor();
      await page.getByTestId('nav-chat').click();
      await button('开始聊天').waitFor();
    }
    await page.reload();
    if (integrated) await page.getByTestId('nav-me').click();
    await button('我的模式').click();

    await page.getByTestId('mode-facts').click();
    await title('事情没说清时，会先怪自己').waitFor();
    assert.equal(await page.getByTestId(/^path-practice/).count(),0);
    await page.setViewportSize({width:320,height:750});
    if (integrated) {
      const fits=await page.getByTestId('ef404-mode-experience').evaluate(el=>{
        const frame=el.getBoundingClientRect();
        return frame.left>=0 && frame.right<=innerWidth &&
          [...el.querySelectorAll('*')].every(node=>{
            const box=node.getBoundingClientRect();
            return box.left>=frame.left-1 && box.right<=frame.right+1;
          });
      });
      assert.equal(fits,true);
    } else {
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > window.innerWidth),false);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(escaped,[]);
    assert.deepEqual(api,[]);
    const ordinary = new URL(root);
    if (integrated) ordinary.pathname='/demo';
    ordinary.search = '';
    await page.goto(ordinary.href);
    await page.getByText('虚构示例 · 未连接服务',{exact:true}).waitFor({state:'hidden'});
    assert.equal(await page.getByText('EF-404 · 隔离 UI 预览',{exact:true}).count(),0);
    console.log('EF-404 browser PASS: guests and empty states, dated paths, edit, start/pause, skip, day two re-entry, per-mode isolation, reload reset, 320px, zero external/API calls');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
