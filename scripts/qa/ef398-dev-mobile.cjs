const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const origin = 'https://dev.douhaoyu.cn';
const sha = process.env.EXPECTED_DEV_SHA;
const out = process.env.QA_OUTPUT;
assert.match(sha, /^[a-f0-9]{40}$/);
assert.ok(out);

async function main() {
  const browser = await chromium.launch();
  try {
    await fs.mkdir(out,{recursive:true});
    const report = [];
    for (const [width,height] of [[390,844],[360,800]]) {
      const ctx = await browser.newContext({ viewport:{width,height}, deviceScaleFactor:1, hasTouch:true, isMobile:true, locale:'zh-CN', timezoneId:'Asia/Shanghai', serviceWorkers:'block' });
      const requests = [];
      await ctx.route('**/*', route => {
        const req = route.request(), u = new URL(req.url());
        if (u.origin === origin && req.method() === 'GET' && !u.pathname.startsWith('/api/') && !u.pathname.startsWith('/ceshi')) return route.continue();
        requests.push({method:req.method(), origin:u.origin, path:u.pathname});
        return route.abort();
      });
      const page = await ctx.newPage();
      await page.goto(origin+'/deployment-version.html',{waitUntil:'domcontentloaded',timeout:15000});
      assert.ok((await page.locator('body').innerText()).includes(sha),'DEV deployment SHA does not match');
      await page.goto(origin+'/demo',{waitUntil:'domcontentloaded',timeout:15000});
      const preview=page.getByTestId('visual-demo');
      await preview.waitFor({state:'visible'});
      const existingTestId = id => preview.getByTestId(id);
      const onlyNewUI = async () => {
        await existingTestId('chat-input').waitFor({state:'visible',timeout:15000});
        assert.equal(await page.getByText('DEV · 纯本地虚构示例',{exact:true}).count(),0,'old top-left notice remains visible');
        for (const id of ['open-visual-demo','close-visual-demo','return-live-chat','switch-space','visual-preview-banner']) {
          assert.equal(await page.getByTestId(id).count(),0,'retired control: '+id);
        }
      };
      assert.equal(new URL(page.url()).pathname,'/demo');
      await onlyNewUI();
      const screens = [];
      const capture=async (id, text, tabs)=> {
        await preview.getByText(text,{exact:true}).first().waitFor({state:'visible',timeout:7000});
        await page.evaluate(()=>document.fonts.ready);
        const dim=await preview.evaluate(el=>({width:window.innerWidth, height:window.innerHeight, scroll:document.documentElement.scrollWidth, content:el.getBoundingClientRect().width}));
        assert.equal(dim.width,width,'actual viewport is not phone width');
        assert.equal(dim.height,height);
        assert.ok(dim.scroll<=width && dim.content<=width,'page overflows horizontally');
        assert.equal(await existingTestId('nav-chat').count(),tabs?1:0);
        assert.equal(await existingTestId('nav-me').count(),tabs?1:0);
        const name=width+'-'+id+'.png';
        await page.screenshot({path:path.join(out,name),animations:'disabled'});
        screens.push({id,name,...dim});
      };
      await capture('1-chat','这段经历和之前聊过的有点像。',true);
      if (process.env.QA_REQUIRE_DRAWER === '1') {
        const menu = existingTestId('dev-chat-history');
        const menuBox = await menu.boundingBox();
        assert.ok(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= width, 'header menu overflows');
        assert.equal(await page.getByTestId('dev-new-chat').count(),0,'new chat lives inside the drawer only');
        await menu.click();
        const drawer = page.getByTestId('dev-chat-history-panel');
        await drawer.waitFor({state:'visible'});
        const box = await drawer.boundingBox();
        assert.ok(box && box.x <= 1 && box.width < width && box.height >= height - 2, 'drawer is not a left overlay');
        const newChat = drawer.getByTestId('dev-new-chat');
        const buttonBox = await newChat.boundingBox();
        const sectionBox = await drawer.getByTestId('dev-chat-history-section-label').boundingBox();
        const rowBox = await drawer.getByTestId('dev-preview-chat-1').boundingBox();
        assert.ok(buttonBox && sectionBox && rowBox && buttonBox.y + buttonBox.height < sectionBox.y && sectionBox.y + sectionBox.height < rowBox.y,'new chat must sit above a separate history section');
        const name=width+'-6-chat-drawer.png';
        await page.screenshot({path:path.join(out,name),animations:'disabled'});
        screens.push({id:'6-chat-drawer',name,width,height});
        await page.getByTestId('dev-preview-chat-0').click();
        await drawer.waitFor({state:'hidden'});
        await preview.getByText('今天下楼散了会儿步。',{exact:true}).waitFor();
        await menu.click();
        await newChat.click();
        await drawer.waitFor({state:'hidden'});
        await preview.getByText('这是一个新对话。想说什么，都可以从这里开始。',{exact:true}).waitFor();
        await existingTestId('chat-input').fill('换个话题：我明天想去买一盆薄荷。');
        await existingTestId('chat-send').click();
        await menu.click();
        await page.getByTestId('dev-preview-chat-1').click();
        await drawer.waitFor({state:'hidden'});
        await existingTestId('chat-input').fill('虚构补充：今天想先停一下。');
        await existingTestId('chat-send').click();
        const hintBox = await existingTestId('pattern-similarity-hint').boundingBox();
        const followBox = await preview.getByText('虚构补充：今天想先停一下。',{exact:true}).boundingBox();
        assert.ok(hintBox && followBox && hintBox.y < followBox.y,'old hint moved below the next message');
        await menu.click();
        await page.getByTestId('dev-chat-history-close').click();
        await drawer.waitFor({state:'hidden'});
        await menu.click();
        await page.getByTestId('dev-preview-chat-2').click();
        await drawer.waitFor({state:'hidden'});
        await preview.getByText('换个话题：我明天想去买一盆薄荷。',{exact:true}).waitFor();
        assert.equal(await existingTestId('pattern-similarity-hint').count(),0);
        await menu.click();
        await page.getByTestId('dev-preview-chat-1').click();
        await drawer.waitFor({state:'hidden'});
      }
      await existingTestId('nav-me').click();
      await capture('2-me',process.env.QA_REQUIRE_LOGIN_ENTRY === '1' ? '登录 / 注册' : '情绪练习者',true);
      await existingTestId('mode-open').click();
      await capture('3-mode-list','忙起来时，容易忽略自己的感受',false);
      await preview.getByRole('button',{name:'查看模式：没人接话时，容易先怪自己',exact:true}).click();
      await capture('4-mode-detail','这条模式的路径',false);
      await existingTestId('path-open-evt-1').click();
      await capture('5-path-entry','可能的关联',false);
      await existingTestId('path-entry-back').click();
      await existingTestId('pattern-back').click();
      await existingTestId('patterns-back').click();
      await existingTestId('nav-chat').click();
      assert.equal(await existingTestId('pattern-similarity-hint').count(),1);
      await onlyNewUI();
      assert.equal(requests.length,0,JSON.stringify(requests));
      let reusedLoginRoute = null;
      if (process.env.QA_REQUIRE_LOGIN_ENTRY === '1') {
        await existingTestId('nav-me').click();
        // This separate navigation permits only the existing form and its own static files;
        // any business call is intercepted, and no field or SMS control is used.
        await ctx.unroute('**/*');
        const loginBlocked = [];
        await ctx.route('**/*', route => {
          const req=route.request(), u=new URL(req.url());
          if (u.origin === origin && req.method() === 'GET' &&
            (u.pathname === '/demo' || (req.resourceType() !== 'document' && /^[/](?:_expo|assets)[/]/.test(u.pathname)) || u.pathname === '/ceshi/login/' || /^[/]ceshi[/](?:_expo|assets)[/]/.test(u.pathname) || u.pathname === '/ceshi/favicon.ico' || u.pathname === '/ceshi/metadata.json')) return route.continue();
          loginBlocked.push({method:req.method(),path:u.pathname});
          return route.abort();
        });
        await Promise.all([page.waitForURL(origin+'/ceshi/login/?entry=chat',{timeout:25000}),existingTestId('visual-open-existing-login').click()]);
        await page.getByTestId('quiz-account-phone').waitFor({state:'visible',timeout:12000});
        await page.getByRole('button',{name:'获取验证码',exact:true}).waitFor({state:'visible',timeout:12000});
        const cancel=page.getByText('返回聊天',{exact:true});
        await cancel.waitFor({state:'visible',timeout:10000});
        assert.equal(await page.getByText('返回测试列表',{exact:true}).count(),0);
        const dim=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth}));
        assert.equal(dim.width,width);
        assert.equal(dim.height,height);
        assert.ok(dim.scroll<=width,'login overflows horizontally');
        assert.ok(!loginBlocked.some(x=>x.method==='POST'),'page entry attempted a write');
        const name=width+'-7-existing-login.png';
        await page.screenshot({path:path.join(out,name),animations:'disabled'});
        screens.push({id:'7-existing-login',name,width,height});
        await Promise.all([page.waitForURL(u=>u.origin===origin && u.pathname==='/demo',{timeout:20000}),cancel.click()]);
        await onlyNewUI();
        const finalChatURL = new URL(page.url());
        assert.equal(finalChatURL.origin,origin);
        assert.equal(finalChatURL.pathname,'/demo');
        assert.ok(['','?preview=chat'].includes(finalChatURL.search),'unexpected chat return query');
        await page.goto(origin+'/ceshi/login/',{waitUntil:'domcontentloaded',timeout:25000});
        await page.getByText('返回测试列表',{exact:true}).waitFor({state:'visible',timeout:15000});
        assert.equal(await page.getByText('返回聊天',{exact:true}).count(),0);
        assert.ok(!loginBlocked.some(x=>x.method==='POST'),'page transitions attempted a write');
        reusedLoginRoute={path:'/ceshi/login/?entry=chat',returnedTo:'/demo',originalRoutePreserved:true,devHasOneInterface:true,businessRequestsAllowed:0,smsSent:false};
      }
      report.push({sha,width,height,screens,outsideStaticRequests:0,reusedLoginRoute});
      await ctx.close();
    }
    await fs.writeFile(path.join(out,'viewport-report.json'),JSON.stringify(report,null,2));
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
