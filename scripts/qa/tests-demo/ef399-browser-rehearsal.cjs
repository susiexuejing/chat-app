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
async function verifyAccountPath(browser) {
  // Use the exported app with a hermetic DEV origin and stub only the server replies.
  // External access and any SMS/calls to the real app are forbidden in this test.
  const origin='https://dev.douhaoyu.cn';
  const endpoint='/ceshi/api/auth/v1/chat-path';
  const row={id:'6af5b861-5ace-4ba5-90aa-c19454a4ca04',createdAt:'2026-12-11T10:45:00.000Z',
    revision:1,unlinked:false,note:'',summary:{event:'会上发言后，没有收到回应。',response:'我先想是不是自己说错了。',followThrough:null}};
  let denied=false, conflict=true, created=false, failWrite=false;
  const calls=[],unexpected=[];
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const read=async()=>{
    await page.getByTestId('nav-me').click();
    await page.getByTestId('mode-open').click();
    await page.getByTestId('account-qa-load').click();
  };
  try {
    await page.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url());
      if(u.origin!==origin) {
        if(u.origin===local&&req.method()==='GET') return route.continue();
        unexpected.push(u.origin);return route.abort();
      }
      if(u.pathname===endpoint||u.pathname===endpoint+'/note'||u.pathname===endpoint+'/unlink'||u.pathname===endpoint+'/rehearse'){
        calls.push([req.method(),u.pathname,req.method()==='POST'?req.postDataJSON():null]);
        if(denied) return route.fulfill({status:401,json:{status:'login-required'}});
        if(u.pathname===endpoint) return route.fulfill({json:{status:'signed-in',records:created?[row]:[]}});
        if(u.pathname===endpoint+'/rehearse'){
          assert.equal(created,false);
          assert.equal(req.method(),'POST');
          const input=req.postDataJSON();
          assert.equal(input.text,PATH_REHEARSAL[1]);
          assert.equal(input.consent,true);
          assert.match(input.requestId,/^[a-f0-9-]{36}$/);
          created=!failWrite;
          return route.fulfill({json:{status:'complete',reply:'这是测试回复。',requestId:input.requestId,hint:null,...(failWrite?{pathStatus:'not-saved'}:{})}});
        }
        if(u.pathname===endpoint+'/note'){
          if(conflict){conflict=false;return route.fulfill({status:409,json:{status:'not-current'}});}
          row.note=req.postDataJSON().note; row.revision++;
          return route.fulfill({json:{status:'updated',revision:row.revision}});
        }
        row.unlinked=true;row.revision++;
        return route.fulfill({json:{status:'unlinked',revision:row.revision}});
      }
      if(req.method()!=='GET'||u.pathname.startsWith('/api')||u.pathname.startsWith('/ceshi')) {
        unexpected.push(u.pathname);return route.abort();
      }
      const response=await route.fetch({url:local+u.pathname+u.search});
      return route.fulfill({response});
    });
    await page.goto(origin+'/demo?rehearsal=account-path');
    await page.getByTestId('nav-me').click();
    await page.getByTestId('mode-open').click();
    await page.getByTestId('account-qa-load').waitFor();
    assert.deepEqual(calls,[]);
    await page.getByTestId('account-qa-load').click();
    await page.getByText('还没有关联的路径记录。',{exact:true}).waitFor();
    assert.equal(calls.length,1);
    await page.getByTestId('account-qa-patterns-back').click();
    await page.getByTestId('nav-chat').click();
    await page.getByTestId('account-qa-chat-fixture').click();
    await page.getByTestId('chat-send').click();
    await page.getByText('这是测试回复。',{exact:true}).waitFor();
    assert.equal(calls.filter(call=>call[1]===endpoint+'/rehearse').length,1);
    await read();
    await page.getByTestId('account-qa-mode-open').click();
    await page.getByTestId('account-qa-mode-detail').waitFor();
    assert.equal(await page.getByTestId('account-qa-path-entry').count(),1);
    await page.getByTestId('account-qa-path-entry').click();
    await page.getByTestId('account-qa-record-'+row.id).waitFor();
    denied=true;
    await page.reload();
    await read();
    await page.getByText(/请先用现有的手机号登录入口/).waitFor();
    denied=false;
    await page.reload();
    calls.length=0;
    await read();
    await page.getByTestId('account-qa-mode-open').click();
    await page.getByTestId('account-qa-mode-detail').waitFor();
    await page.getByTestId('account-qa-path-entry').click();
    await page.getByTestId('account-qa-record-'+row.id).waitFor();
    await page.getByText(row.summary.response,{exact:true}).waitFor();
    await page.getByTestId('account-qa-edit').click();
    await page.getByTestId('account-qa-note').fill('下次我想先问一句。');
    await page.getByTestId('account-qa-note-save').click();
    await page.getByText('记录有更新，未覆盖。请返回路径列表重新读取。',{exact:true}).waitFor();
    assert.equal(await page.getByTestId('account-qa-note').inputValue(),'下次我想先问一句。');
    assert.equal(calls.length,2);
    await page.getByTestId('account-qa-path-back').click();
    await page.getByTestId('account-qa-mode-back').click();
    await page.getByTestId('account-qa-load').click();
    await page.getByTestId('account-qa-mode-open').click();
    await page.getByTestId('account-qa-mode-detail').waitFor();
    await page.getByTestId('account-qa-path-entry').click();
    await page.getByTestId('account-qa-edit').click();
    await page.getByTestId('account-qa-note').fill('下次我想先问一句。');
    await page.getByTestId('account-qa-note-save').click();
    await page.getByText('已保存你的理解。',{exact:true}).waitFor();
    await page.getByTestId('account-qa-unlink').click();
    assert.equal(calls.length,4);
    await page.getByTestId('account-qa-unlink-confirm').click();
    await page.getByText('已取消关联，原记录仍保留。',{exact:true}).waitFor();
    assert.equal(calls.length,5);
    assert.deepEqual(calls[4],['POST',endpoint+'/unlink',{id:row.id,revision:2}]);
    await page.reload();
    await read();
    assert.equal(await page.getByTestId('account-qa-mode-open').count(),0);
    await page.getByTestId('account-qa-unlinked-entry').click();
    await page.getByText(row.note,{exact:true}).waitFor();
    await page.getByText('已取消关联，记录仍保留。',{exact:true}).waitFor();
    denied=true;
    await page.reload();
    await read();
    await page.getByText(/请先用现有的手机号登录入口/).waitFor();
    assert.equal(await page.getByTestId('account-qa-path-entry').count(),0);
    denied=false; created=false; failWrite=true; calls.length=0;
    await page.reload();
    await page.getByTestId('account-qa-chat-fixture').click();
    await page.getByTestId('chat-send').click();
    await page.getByText('这是测试回复。',{exact:true}).waitFor();
    await page.getByText('回复已收到，这次路径记录未能确认保存。',{exact:true}).waitFor();
    assert.equal(await page.getByTestId('pattern-similarity-hint').count(),0);
    assert.equal(await page.getByTestId('chat-send').isDisabled(),true);
    await read();
    await page.getByText('还没有关联的路径记录。',{exact:true}).waitFor();
    assert.equal(calls.filter(call=>call[1]===endpoint+'/rehearse').length,1);
    assert.deepEqual(unexpected,[]);
    console.log('EF399_BROWSER_ACCOUNT_CONTRACT_PASS simulated sign-in; new path readback and write-not-confirmed');
  } finally {await page.close();}
}
(async()=>{
  const browser=await chromium.launch();
  try { for (const [w,h] of [[390,844],[360,800]]) await verify(browser,w,h); await verifyAccountPath(browser); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});

