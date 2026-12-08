// Browser contract rehearsal for the public build. All responses are local
// fixtures; this script must never contact an actual DEV host or SMS provider.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { stat } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const dir = path.resolve(process.argv[2] || 'dist/tests-public');
const candidateTarget=process.env.QUIZ_BROWSER_TARGET||'dev';
assert.ok(['dev','production'].includes(candidateTarget));
const origin=candidateTarget==='production'?'https://ceshi.douhaoyu.cn':'https://dev.douhaoyu.cn';
const otherOrigin=candidateTarget==='production'?'https://dev.douhaoyu.cn':'https://ceshi.douhaoyu.cn';
const prefix = '/ceshi/';
const api = prefix + 'api/auth/v1/';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// Fixed mixed/tied fixture, counted independently from the product scorer
// using the native scoring-sheet question partitions. Also exercise payload
// assignment, not just shape, so a dropped or swapped choice cannot pass.
const keyByDimension = {
  EI:[1,8,11,14,17,24,27,30,33,40,43,46,49,56,59,62,65,72,75,78,81,88,91,93],
  SN:[2,5,12,15,18,21,28,31,34,37,44,47,50,53,60,63,66,69,76,79,82,85,92],
  TF:[3,6,9,16,19,22,25,32,35,38,41,48,51,54,57,64,67,70,73,80,83,86,89],
  JP:[4,7,10,13,20,23,26,29,36,39,42,45,52,55,58,61,68,71,74,77,84,87,90],
};
const expected = { EI:[12,12], SN:[12,11], TF:[14,9], JP:[12,11] };
const reportTitles = { EI:'精力与交流', SN:'信息与理解', TF:'判断与取舍', JP:'计划与节奏' };
const scoreLabels = { EI:['外向','内向'], SN:['实感','直觉'], TF:['思考','情感'], JP:['判断','感知'] };
const interpretationBranch = { EI:'无明显偏向，两种方式选得一样多', SN:'从具体细节切入',
  TF:'先比较理由和标准', JP:'先把安排定下来' };
const answerFor = q => (q-1)%3===0 || (q-1)%7===0 || [11,14,17].includes(q) ? 'B' : 'A';
const questionId = q => 'q' + String(q).padStart(2,'0');
const expectedChoices = new Map(Array.from({length:93},(_,i)=>[questionId(i+1),answerFor(i+1)]));
const testPhone = '+8613200000000'; // Synthetic inputs, never transmitted.
const otherTestPhone = '+8613300000000';
const fixtureCode = '482931';

let phase = 'prepare';
async function main() {
  assert.ok((await stat(path.join(dir, 'index.html'))).isFile());
  const ids = Object.values(keyByDimension).flat().sort((a,b)=>a-b);
  assert.deepEqual(ids,Array.from({length:93},(_,i)=>i+1));
  assert.deepEqual(Object.fromEntries(Object.entries(keyByDimension).map(([dimension,questions])=>{
    const right=questions.filter(q=>answerFor(q)==='B').length;
    return [dimension,[questions.length-right,right]];
  })),expected);
  const browser = await chromium.launch({ headless: true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
    ...(process.env.CHROMIUM_PATH ? { executablePath:process.env.CHROMIUM_PATH } : {}) });
  try {
    const ctx = await browser.newContext({ viewport:{ width:390, height:844 }, serviceWorkers:'block' });
    const unexpected = [], errors = [], requests = [];
    let otherOriginApiCalls = 0;
    let signedIn = null, challenge = null, uncertainNextSend=false, expireNextCode=false;
    let providerAttemptCount=0,dailySendBudgetExhausted=false;
    let kindnessSaveWithoutReceipt = false;
    const kindnessWrites = [];
    const intents = new Set(), reports = new Map(), kindnessByAccount = new Map(), accounts = new Map();
    const report = { id:'1', type:null, sides:Object.entries(expected).map(([dimension,scores]) => ({
      dimension, preferred:scores[0]===scores[1]?null:dimension[scores[0]>scores[1]?0:1], scores,
    })) };
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      const reply = (status, json) => route.fulfill({ status, json });
      if (url.origin===otherOrigin && url.pathname.startsWith(api)) {
        otherOriginApiCalls++;
        return route.abort();
      }
      if (![origin,otherOrigin].includes(url.origin) || !url.pathname.startsWith(prefix)) {
        unexpected.push([req.method(), url.origin, url.pathname]); return route.abort();
      }
      if (url.pathname.startsWith(api)) {
        const name = url.pathname.slice(api.length), method = req.method();
        requests.push(method + ' ' + name);
        if (name === 'result' && method === 'GET') return signedIn
          ? reply(200,{status:'signed-in',report:reports.get(signedIn)??null}) : reply(401,{status:'login-required'});
        const body = req.postDataJSON() || {};
        if(name==='kindness-result'){
          if(!signedIn)return reply(401,{status:'login-required'});
          const history=kindnessByAccount.get(signedIn)??[];
          if(method==='GET')return reply(200,{status:'signed-in',kindnessHistory:history});
          assert.match(body.submissionId,/^[a-f0-9]{32}$/);
          assert.deepEqual(body.answers,['A','A','B','B','C']);
          kindnessWrites.push(body.submissionId);
          if (kindnessWrites.length > 1) {
            assert.equal(body.submissionId, kindnessWrites[0], 'retry must reuse the original submission ID');
            assert.equal(history.length, 1, 'exactly one saved report before replay');
            return reply(200,{status:'saved',kindnessReport:history[0]});
          }
          const report={id:String(history.length+1),winners:['A','B'],createdAt:'2026-12-02T00:00:00.000Z'};
          kindnessByAccount.set(signedIn,[report,...history]);
          kindnessSaveWithoutReceipt = true;
          return reply(503,{status:'try-again'});
        }
        if (name === 'challenge' && method === 'POST' && !signedIn && body.consent === true &&
          [testPhone, otherTestPhone].includes(body.phone) && /^[a-f0-9]{32}$/.test(body.requestId) && !intents.has(body.requestId)) {
          intents.add(body.requestId);
          if(dailySendBudgetExhausted)return reply(422,{status:'not-verified'});
          providerAttemptCount++;
          if(uncertainNextSend){uncertainNextSend=false;return reply(503,{status:'try-again'});}
          challenge={phone:body.phone,id:String(intents.size).padStart(32,'0')};
          return reply(200,{status:'pending',challengeId:challenge.id});
        }
        if (name === 'verify' && method === 'POST' && !signedIn && challenge && body.consent === true &&
          body.phone === challenge.phone && body.code === fixtureCode && body.challengeId === challenge.id) {
          if(expireNextCode){expireNextCode=false;challenge=null;return reply(422,{status:'not-verified'});}
          signedIn=challenge.phone; challenge=null;
          if(!accounts.has(signedIn)) accounts.set(signedIn,{id:accounts.size+1});
          return reply(200,{status:'verified'});
        }
        if (name === 'result' && method === 'POST' && signedIn && !reports.has(signedIn) && /^[a-f0-9]{32}$/.test(body.submissionId) &&
          Array.isArray(body.choices) && body.choices.length === 93 && new Set(body.choices.map(c=>c.id)).size === 93 &&
          body.choices.every(c=>expectedChoices.has(c.id)&&expectedChoices.get(c.id)===c.option)) {
          reports.set(signedIn,report);
          return reply(200,{status:'saved',report});
        }
        if (name === 'logout' && method === 'POST' && signedIn) { signedIn = null; return reply(200,{status:'signed-out'}); }
        unexpected.push([method, name]); return reply(400,{status:'try-again'});
      }
      if (req.method() !== 'GET' || (!['document','script','stylesheet','font','image'].includes(req.resourceType()) && url.pathname !== prefix + 'favicon.ico')) {
        unexpected.push([req.method(), url.pathname, req.resourceType()]); return route.abort();
      }
      if(candidateTarget==='production'&&url.origin===origin&&url.pathname.startsWith(prefix+'legal/')){
        const name=url.pathname.slice((prefix+'legal/').length);
        if(name==='privacy.html'||name==='terms.html')
          return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><h1>Policy fixture</h1>'});
      }
      const entryPath = url.pathname === prefix + 'login/' || url.pathname === prefix + 'login';
      const relative = entryPath ? 'index.html' : decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
      const file = path.resolve(dir, relative);
      if (!file.startsWith(dir + path.sep)) return route.abort();
      try { return await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)] || 'application/octet-stream'}); }
      catch { return route.fulfill({status:404,body:''}); }
    });
    await ctx.routeWebSocket('**/*', ws => { unexpected.push(['websocket']); ws.close(); });
    const p = await ctx.newPage();
    p.on('pageerror', err => errors.push(err.name));
    const el = id => p.getByTestId('quiz-account-' + id);
    const openPolicy=async id=>{
      const before=requests.length, from=p.url();
      const link=el('policy-'+id);
      const to=prefix+'legal/'+id+'.html';
      assert.equal(await link.getAttribute('href'),to);
      assert.equal(await link.getAttribute('target'),'_blank');
      assert.match(await link.getAttribute('rel'),/\bnoopener\b/);
      const [policy]=await Promise.all([p.waitForEvent('popup'),link.click()]);
      await policy.getByRole('heading',{name:'Policy fixture'}).waitFor();
      assert.equal(policy.url(),origin+to);
      await policy.close();
      assert.equal(p.url(),from);
      assert.equal(requests.length,before);
      assert.equal(await el('send').isEnabled(),false);
    };
    await p.goto(origin + prefix);
    const login=async ({checkConsent=false, phone=testPhone}={})=>{
      await el('phone').fill(phone.slice(3));
      assert.equal(await el('send').isEnabled(),false);
      const before=requests.length;
      await el('consent').click();
      await el('send').click();
      await el('code').fill(fixtureCode);
      if(checkConsent){
        await el('consent').click();
        assert.equal(await el('verify').isEnabled(),false);
        assert.deepEqual(requests.slice(before),['POST challenge']);
        await el('consent').click();
      }
      await el('verify').click();
    };
    phase = 'direct-load';
    await p.goto(origin + prefix + 'login/');
    await p.getByRole('heading',{name:'登录 / 注册',exact:true}).waitFor();
    await el('phone').waitFor();
    assert.equal(new URL(p.url()).pathname.replace(/\/$/,''), prefix + 'login');
    assert.deepEqual(requests,[]);
    assert.equal(await el('code').count(),0);
    assert.equal(await el('verify').count(),0);
    assert.equal(accounts.size,0);
    if(candidateTarget==='production'){
      await el('phone').fill(testPhone.slice(3));
      await openPolicy('privacy');
      assert.equal(await el('phone').inputValue(),testPhone.slice(3));
    }else{
      assert.equal(await el('policy-privacy').count(),0);
      assert.equal(await el('policy-terms').count(),0);
    }
    phase = 'direct-verify';
    await login();
    assert.equal(accounts.size,1);
    const firstAccount=accounts.get(testPhone);
    phase = 'direct-return';
    await p.waitForURL(url=>url.origin===origin&&url.pathname===prefix&&url.search==='?fromLogin=1');
    phase = 'home-session-read';
    await p.getByText('已登录。可开始测试，也可在对应的测试卡片查看已保存结果。',{exact:true}).waitFor();
    await el('intro').waitFor();
    await el('report').waitFor({state:'hidden'});
    assert.equal(reports.size,0);
    assert.equal(new URL(p.url()).pathname.replace(/\/$/,''), prefix.slice(0,-1));
    assert.deepEqual(requests,['POST challenge','POST verify','GET result']);
    await p.getByRole('heading',{name:'测试列表',exact:true}).waitFor();
    await p.getByTestId('quiz-personality-card').waitFor();
    await p.getByTestId('quiz-kindness-card').waitFor();
    assert.equal(await p.getByTestId('kindness-progress').count(),0);
    await el('logout').click();
    await p.getByRole('button',{name:'登录 / 注册',exact:true}).waitFor();
    assert.deepEqual(requests,['POST challenge','POST verify','GET result','POST logout']);
    phase = 'direct-cancel';
    await p.goto(origin + prefix + 'login/');
    await el('cancel-login').click();
    await el('intro').waitFor();
    assert.equal(new URL(p.url()).pathname.replace(/\/$/,''),prefix.slice(0,-1));
    assert.deepEqual(requests,['POST challenge','POST verify','GET result','POST logout']);
    phase = 'guest-quiz';
    requests.length=0;
    phase = 'browser-integrity';
    const personalityCard=p.getByTestId('quiz-personality-card');
    await personalityCard.getByText('人格测试｜16 型性格偏好测试',{exact:true}).waitFor();
    await personalityCard.getByText('93 道题 · 免费查看结果',{exact:true}).waitFor();
    const cards=p.locator('[data-testid="quiz-kindness-card"], [data-testid="quiz-personality-card"]');
    await cards.nth(1).waitFor();
    assert.equal(await cards.first().getAttribute('data-testid'),'quiz-kindness-card');
    await cards.first().getByRole('button',{name:'开始测试',exact:true}).waitFor();
    await el('intro').click();
    await el('phone').waitFor({state:'hidden'});
    phase = 'direct-cancel';
    await el('start').click();
    await el('answer-' + answerFor(1)).click();
    await el('next').click();
    await el('exit-answers').click();
    await p.getByText('退出后，本次答案不会保留。',{exact:true}).waitFor();
    await el('keep-answering').click();
    await el('progress').filter({hasText:/^2 \/ 93$/}).waitFor();
    await p.getByRole('button',{name:'上一题',exact:true}).click();
    await el('progress').filter({hasText:/^1 \/ 93$/}).waitFor();
    await el('answer-' + answerFor(1)).and(p.locator('[aria-pressed="true"]')).waitFor();
    await el('exit-answers').click();
    await el('discard').click();
    await el('intro').click();
    await el('start').click();
    await el('next').and(p.locator('[aria-disabled="true"]')).waitFor();
    phase = 'guest-quiz';
    for (let q=1; q<=93; q++) { await el('answer-' + answerFor(q)).click(); await el('next').click(); }
    await el('view-result').waitFor();
    await el('phone').waitFor({state:'hidden'});
    assert.deepEqual(requests, []);
    await el('view-result').click();
    await el('phone').waitFor();
    if(candidateTarget==='production')await openPolicy('terms');
    await el('cancel-login').click();
    await el('view-result').waitFor();
    await el('edit').click();
    assert.equal((await el('progress').innerText()).trim(),'93 / 93');
    assert.equal(await el('answer-' + answerFor(93)).getAttribute('aria-pressed'),'true');
    await el('next').click();
    await el('view-result').click();

    if(candidateTarget==='production'){
      phase = 'guest-quota-refusal-retains-long-answers';
      const before={attempts:providerAttemptCount,people:accounts.size,personality:reports.size,kindness:kindnessWrites.length};
      const oldLength=requests.length;
      dailySendBudgetExhausted=true;
      await el('phone').fill(testPhone);
      await el('consent').click();
      await el('send').click();
      await p.getByRole('alert').filter({hasText:'未能确认验证码发送'}).waitFor();
      await el('verify').waitFor({state:'hidden'});
      await el('resend').waitFor();
      await el('cancel-login').click();
      await el('view-result').waitFor();
      await el('edit').click();
      assert.equal((await el('progress').innerText()).trim(),'93 / 93');
      assert.equal(await el('answer-' + answerFor(93)).getAttribute('aria-pressed'),'true');
      await p.getByRole('button',{name:'上一题',exact:true}).click();
      assert.equal((await el('progress').innerText()).trim(),'92 / 93');
      assert.equal(await el('answer-' + answerFor(92)).getAttribute('aria-pressed'),'true');
      await el('next').click();
      await el('next').click();
      assert.deepEqual(requests.slice(oldLength),['POST challenge']);
      assert.deepEqual({attempts:providerAttemptCount,people:accounts.size,personality:reports.size,kindness:kindnessWrites.length},before);
      dailySendBudgetExhausted=false;
      requests.length=oldLength;
      await el('view-result').click();
      await el('phone').waitFor();
    }
    const inspectReport=async()=>{
      await el('report').waitFor();
      const reportText=await el('report').innerText();
      await el('report').getByText('本次包含无明显偏好的维度',{exact:true}).waitFor();
      assert.doesNotMatch(reportText,/\b[EI][SN][TF][JP]\b/);
      const interpretations=[];
      for(const [dimension,scores] of Object.entries(expected)){
        const card=el('dimension-'+dimension);
        await card.waitFor();
        await card.getByText(reportTitles[dimension],{exact:true}).waitFor();
        const score=(await card.getByTestId('quiz-account-score-'+dimension).innerText()).trim();
        const [a,b]=scoreLabels[dimension];
        assert.equal(score,`${a} ${scores[0]} · ${b} ${scores[1]}${dimension==='EI'?' · 无明显偏向':''}`);
        const paragraph=card.getByTestId('quiz-account-interpretation-'+dimension);
        await paragraph.waitFor();
        const text=(await paragraph.innerText()).trim();
        assert.equal(text,interpretationBranch[dimension],'expected original report copy for '+dimension);
        interpretations.push(text);
      }
      assert.equal(new Set(interpretations).size,4);
      return interpretations;
    };
    assert.deepEqual(requests,[]);
    await login({checkConsent:true});
    phase = 'quiz-save';
    const saved=await inspectReport();
    assert.deepEqual(requests,['POST challenge','POST verify','POST result']);
    await el('logout').click();
    await el('intro').waitFor();
    await el('report').waitFor({state:'hidden'});
    phase = 'existing-account';
    await el('read').click();
    await el('phone').waitFor();
    assert.deepEqual(requests,['POST challenge','POST verify','POST result','POST logout','GET result']);
    await login();
    await p.getByText('已登录。可开始测试，也可在对应的测试卡片查看已保存结果。',{exact:true}).waitFor();
    await el('report').waitFor({state:'hidden'});
    assert.equal(accounts.size,1);
    assert.equal(accounts.get(testPhone),firstAccount);
    await el('latest').click();
    assert.deepEqual(await inspectReport(),saved);
    assert.deepEqual(requests,['POST challenge','POST verify','POST result','POST logout','GET result',
      'POST challenge','POST verify','GET result','GET result']);
    await el('logout').click();
    await el('intro').waitFor();
    await el('report').waitFor({state:'hidden'});
    assert.deepEqual(requests,['POST challenge','POST verify','POST result','POST logout','GET result',
      'POST challenge','POST verify','GET result','GET result','POST logout']);
    await el('latest').click();
    await p.getByText('验证后打开「人格测试」最近一次保存的报告。',{exact:true}).waitFor();
    await login();
    assert.deepEqual(await inspectReport(),saved);
    assert.deepEqual(requests.slice(-4),['GET result','POST challenge','POST verify','GET result']);
    assert.equal(requests.filter(x=>x==='POST result').length,1,'reading an existing report must not save one');
    await el('return-list').click();
    await el('intro').waitFor();
    await el('logout').click();
    await el('report').waitFor({state:'hidden'});
    phase = 'browser-integrity';
    requests.length=0;
    await p.getByTestId('quiz-kindness-start').click();
    const progress=p.getByTestId('kindness-progress'), next=p.getByTestId('kindness-next');
    for(const [i,answer] of [...'AABBC'].entries()){
      assert.equal(await progress.textContent(),(i+1)+' / 5');
      await p.getByTestId('kindness-answer-'+answer).click();
      if(i===4) assert.deepEqual(requests,[]);
      await next.click();
    }
    await el('phone').waitFor();
    assert.equal(await p.getByTestId('kindness-result-A').count(),0);
    assert.deepEqual(requests,['GET kindness-result']);
    await el('cancel-login').click();
    assert.equal(await progress.textContent(),'5 / 5');
    await next.click();
    await el('phone').waitFor();
    phase = 'kindness-save-retry';
    await login();
    await p.getByText('暂时无法读取或保存结果。请重试，本次答案仍保留。',{exact:true}).waitFor();
    assert.equal(kindnessSaveWithoutReceipt,true);
    assert.equal(await progress.textContent(),'5 / 5');
    assert.equal(await p.getByTestId('kindness-result-A').count(),0);
    assert.equal(await p.getByTestId('kindness-answer-C').getAttribute('aria-pressed'),'true');
    assert.equal(kindnessWrites.length,1,'must not automatically retry the save');
    await next.click();
    await p.getByTestId('kindness-tie').waitFor();
    await p.getByTestId('kindness-result-A').waitFor();
    await p.getByTestId('kindness-result-B').waitFor();
    assert.deepEqual(requests,['GET kindness-result','GET kindness-result','POST challenge','POST verify','POST kindness-result','POST kindness-result']);
    await el('logout').click();
    await p.getByTestId('quiz-kindness-history').click();
    await el('phone').waitFor();
    await login();
    await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
    await p.getByRole('button',{name:/查看结果$/}).click();
    await p.getByTestId('kindness-result-A').waitFor();
    await p.getByTestId('kindness-result-B').waitFor();
    await p.getByRole('button',{name:'返回历史结果',exact:true}).click();
    await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
    assert.equal(await p.getByTestId('kindness-result-A').count(),0);
    assert.equal(kindnessByAccount.get(testPhone).length,1);
    assert.equal(kindnessWrites.length,2);
    assert.equal(kindnessWrites[0],kindnessWrites[1]);
    assert.equal(accounts.size,1);
    phase = 'kindness-history-account-switch';
    requests.length=0;
    await el('logout').click();
    await p.getByTestId('quiz-kindness-history').waitFor();
    assert.equal(await p.getByTestId('kindness-result-A').count(),0);
    await p.getByTestId('quiz-kindness-history').click();
    await el('phone').waitFor();
    await login({phone:otherTestPhone});
    await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
    await p.getByText('这个账号还没有已保存的五题测试结果。',{exact:true}).waitFor();
    assert.equal(await p.getByRole('button',{name:/查看结果$/}).count(),0);
    assert.equal(await p.getByTestId('kindness-result-B').count(),0);
    assert.deepEqual(requests,['POST logout','GET kindness-result','POST challenge','POST verify','GET kindness-result']);
    assert.equal(accounts.size,2);
    assert.equal(kindnessByAccount.get(testPhone).length,1);
    assert.equal(kindnessByAccount.has(otherTestPhone),false);
    phase = 'direct-login-with-kindness-only';
    await el('logout').click();
    await p.getByRole('button',{name:'登录 / 注册',exact:true}).waitFor();
    // Model a returning account with only the five-question report.
    reports.delete(testPhone);
    assert.equal(kindnessByAccount.get(testPhone).length,1);
    requests.length=0;
    await p.goto(origin + prefix + 'login/');
    await login();
    await p.getByText('已登录。可开始测试，也可在对应的测试卡片查看已保存结果。',{exact:true}).waitFor();
    await p.getByRole('heading',{name:'测试列表',exact:true}).waitFor();
    await p.getByTestId('quiz-personality-card').waitFor();
    await p.getByTestId('quiz-kindness-card').waitFor();
    assert.equal(await progress.count(),0);
    assert.equal(await el('report').count(),0);
    assert.deepEqual(requests,['POST challenge','POST verify','GET result']);
    await el('latest').click();
    await p.getByText('这个账号还没有保存过「人格测试」的报告。',{exact:true}).waitFor();
    await p.getByTestId('quiz-kindness-history').click();
    await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
    const savedKindness = p.getByRole('button',{name:/查看结果$/});
    assert.equal(await savedKindness.count(),1);
    await savedKindness.click();
    await p.getByTestId('kindness-result-A').waitFor();
    await p.getByTestId('kindness-result-B').waitFor();
    assert.deepEqual(requests,['POST challenge','POST verify','GET result','GET result','GET kindness-result']);
    // Model returning to a page restored by the browser, not a real device switch.
    const returnFromInterruption = () => p.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}));
      window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
    });
    const reopenCue = p.getByText('为了保护隐私，已隐藏五题测试记录。可在「你是哪种懂事」卡片点击「历史结果」继续查看。',{exact:true});
    for (const protectedView of ['report','history']) {
      phase = 'browser-integrity';
      if (protectedView === 'history') {
        await p.getByRole('button',{name:'返回历史结果',exact:true}).click();
        await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
      }
      requests.length=0;
      await returnFromInterruption();
      await p.getByRole('heading',{name:'测试列表',exact:true}).waitFor();
      await reopenCue.waitFor();
      assert.equal(await p.getByTestId('kindness-result-A').count(),0);
      assert.equal(await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).count(),0);
      assert.deepEqual(requests,[]);
      await p.getByTestId('quiz-kindness-history').click();
      await savedKindness.click();
      await p.getByTestId('kindness-result-A').waitFor();
      await p.getByTestId('kindness-result-B').waitFor();
      assert.deepEqual(requests,['GET kindness-result']);
    }
    assert.equal(kindnessWrites.length,2);
    assert.equal(kindnessByAccount.get(testPhone).length,1);
    if(candidateTarget==='production'){
      phase='browser-integrity';
      await el('logout').click();
      await p.getByTestId('quiz-kindness-history').click();
      await el('phone').waitFor();
      await p.clock.setFixedTime(new Date('2026-12-07T01:30:00.000Z'));
      requests.length=0;
      await el('phone').fill(testPhone.slice(3));
      await el('consent').click();
      uncertainNextSend=true;
      await el('send').click();
      await p.getByRole('alert').filter({hasText:'未能确认验证码发送'}).waitFor();
      assert.deepEqual(requests,['POST challenge']);
      await el('resend').click();
      await p.getByRole('alert').filter({hasText:'请稍等'}).waitFor();
      assert.deepEqual(requests,['POST challenge']);
      await p.clock.setFixedTime(new Date('2026-12-07T01:31:01.000Z'));
      await el('resend').click();
      await el('code').fill(fixtureCode);
      expireNextCode=true;
      await el('verify').click();
      await p.getByRole('alert').filter({hasText:'验证码无效、过期或核验未确认'}).waitFor();
      assert.deepEqual(requests,['POST challenge','POST challenge','POST verify']);
      await p.clock.setFixedTime(new Date('2026-12-07T01:32:02.000Z'));
      await el('resend').click();
      await el('code').fill(fixtureCode);
      await el('verify').click();
      await p.getByRole('heading',{name:'历史结果：你是哪种懂事'}).waitFor();
      assert.deepEqual(requests,['POST challenge','POST challenge','POST verify','POST challenge','POST verify','GET kindness-result']);
      assert.equal(kindnessByAccount.get(testPhone).length,1);
      assert.equal(kindnessWrites.length,2);
    }
    const other=await ctx.newPage();
    await other.goto(otherOrigin+prefix);
    await other.getByTestId('quiz-account-read').click();
    await other.getByRole('alert').filter({hasText:'暂时无法读取已保存报告'}).waitFor();
    assert.equal(otherOriginApiCalls,0,'a quiz frontend must never call its API on the other deployment hostname');
    await other.close();
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('Public client browser contract: PASS; standalone registration/login without a quiz write, 93 mixed choices, EI tie, four interpretations retained on same-account readback; five-question save retry recovers one report without another SMS, then same-account history works, a different account sees an empty history, and browser restoration hides report/history with a read-only reopening path; no DEV/real SMS/backend tested.');
  } finally { await browser.close(); }
}
main().catch(error => {
  const reason = error?.name === 'TimeoutError' ? 'timeout' : error?.name === 'AssertionError' ? 'assertion' : 'error';
  console.error('EF397_PUBLIC_FAILURE ' + phase + ' ' + reason);
  process.exitCode=1;
});
