'use strict';
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
const {PATH_REHEARSAL} = require('../../../client/features/synthetic-demo/repository.js');
const local = 'http://127.0.0.1:8421';
async function verify(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  const unauthorized = [];
  const pathCards = () => page.locator('[data-testid^="path-open-"]');
  const mode = page.getByRole('button',{name:'查看模式：没人回应时，我有时会先怀疑自己'});
  const hint = page.getByTestId('pattern-similarity-hint');
  const openedMode = async () => {
    await page.getByTestId('nav-me').click();
    await page.getByTestId('mode-open').click();
    await page.getByTestId('patterns-list').waitFor();
  };
  const backToChat = async () => {
    await page.getByTestId('patterns-back').click();
    await page.getByTestId('nav-chat').click();
  };
  const send = async index => {
    await page.getByRole('button',{name:'切换虚构聊天示例'}).click();
    await page.getByTestId('path-rehearsal-example-'+index).click();
    assert.equal(await page.getByTestId('chat-input').inputValue(), PATH_REHEARSAL[index]);
    await page.getByTestId('chat-send').click();
    await page.getByText(PATH_REHEARSAL[index],{exact:true}).first().waitFor();
  };
  try {
    await page.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== local || request.method() !== 'GET' || url.pathname.startsWith('/api') || url.pathname.startsWith('/ceshi/')) {
        unauthorized.push(url.origin === local ? url.pathname : url.origin);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(local+'/demo?rehearsal=path');
    await page.getByText('虚构路径演练', {exact:false}).waitFor();
    await send(0);
    await openedMode();
    await page.getByTestId('patterns-empty').waitFor();
    await backToChat();
    await send(1);
    assert.equal(await hint.count(), 0);
    await openedMode();
    await page.getByText('1 条路径记录',{exact:true}).waitFor();
    await backToChat();
    await send(2);
    await openedMode();
    await page.getByText('1 条路径记录',{exact:true}).waitFor();
    await page.getByRole('button',{name:'查看模式：这次没收到回应，我先怀疑自己',exact:true}).click();
    await pathCards().first().click();
    await page.getByTestId('path-record-detail').waitFor();
    const response = page.getByTestId('path-my-response');
    const association = page.getByTestId('path-possible-association');
    await response.getByText('我的回应',{exact:true}).waitFor();
    await response.getByText('我先怀疑是不是自己说错了。 后来我直接问了大家怎么看。',{exact:true}).waitFor();
    assert.ok(!(await association.innerText()).includes('直接问了大家'));
    await association.getByText('暂不归纳为反复出现的模式。',{exact:true}).waitFor();
    await page.getByTestId('path-entry-back').click();
    await page.getByTestId('pattern-back').click();
    await backToChat();
    await send(3);
    await hint.waitFor();
    await send(4);
    const content = await page.getByTestId('visual-demo').innerText();
    assert.equal(await hint.count(),1);
    assert.ok(content.indexOf(PATH_REHEARSAL[3]) < content.indexOf('这段经历和之前聊过的有点像。'));
    assert.ok(content.indexOf('这段经历和之前聊过的有点像。') < content.indexOf(PATH_REHEARSAL[4]));
    await openedMode();
    await page.getByText('2 条路径记录',{exact:true}).waitFor();
    await mode.click();
    assert.equal(await pathCards().count(),2);
    const pathsText=await page.getByTestId('pattern-detail').innerText();
    assert.ok(PATH_REHEARSAL.every(input=>!pathsText.includes(input)));
    await pathCards().first().click();
    await page.getByTestId('path-possible-association').getByText('另一次经历也出现了相似反应，可以先留意。',{exact:true}).waitFor();
    await page.getByTestId('path-entry-back').click();
    await backAfterDetail();
    assert.equal(await hint.count(),1);
    await page.reload();
    await openedMode();
    await page.getByTestId('patterns-empty').waitFor();
    await page.goto(local+'/demo?rehearsal=path-consent');
    await page.getByText('整理路径已关闭，仍然可以聊天。',{exact:false}).waitFor();
    await send(1);
    await openedMode();
    await page.getByTestId('patterns-empty').waitFor();
    await page.getByTestId('patterns-back').click();
    const captureSwitch=page.getByRole('switch',{name:'整理路径'});
    await page.getByText('已关闭',{exact:true}).waitFor();
    assert.equal(await captureSwitch.getAttribute('aria-checked'),'false');
    await captureSwitch.press('Space');
    await page.getByText('已开启',{exact:true}).waitFor();
    assert.equal(await captureSwitch.getAttribute('aria-checked'),'true');
    await page.getByTestId('nav-chat').click();
    await send(1);
    await openedMode();
    await page.getByText('1 条路径记录',{exact:true}).waitFor();
    await page.getByTestId('patterns-back').click();
    await captureSwitch.click();
    await page.getByText('已关闭',{exact:true}).waitFor();
    assert.equal(await captureSwitch.getAttribute('aria-checked'),'false');
    await page.getByTestId('nav-chat').click();
    await send(3);
    assert.equal(await hint.count(),0);
    await openedMode();
    await page.getByText('1 条路径记录',{exact:true}).waitFor();
    await page.reload();
    await page.getByTestId('nav-me').click();
    await page.getByText('已关闭',{exact:true}).waitFor();
    await page.getByTestId('mode-open').click();
    await page.getByTestId('patterns-empty').waitFor();
    assert.deepEqual(unauthorized,[]);
    console.log('EF399_BROWSER_PATH_PASS', width, height);
  } finally {
    await page.close();
  }
  async function backAfterDetail() {
    await page.getByTestId('pattern-back').click();
    await backToChat();
  }
}
(async()=>{
  const browser=await chromium.launch();
  try { for (const [w,h] of [[390,844],[360,800]]) await verify(browser,w,h); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
