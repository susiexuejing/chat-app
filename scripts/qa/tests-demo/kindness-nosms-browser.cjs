'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const { chromium }=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(process.argv[2]);
const contentTypes={'.js':'text/javascript','.css':'text/css','.html':'text/html','.ico':'image/x-icon'};
const blocked=[];
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||!url.pathname.startsWith('/ceshi/')||url.pathname.includes('/api/')){
    blocked.push('non-static');res.writeHead(404).end();return;
  }
  const name=url.pathname.slice('/ceshi/'.length)||'index.html';
  const file=path.resolve(root,name);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
    res.writeHead(404).end();return;
  }
  res.setHeader('Content-Type',contentTypes[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  const files=fs.readdirSync(path.join(root,'_expo/static/js/web')).filter(n=>n.startsWith('entry-'));
  assert.equal(files.length,1);
  const entry=fs.readFileSync(path.join(root,'_expo/static/js/web',files[0]),'utf8');
  assert.ok(entry.includes('EF_QUIZ_EXISTING_DEV_CESHI_BUILD')&&entry.includes('https://dev.douhaoyu.cn'));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin){blocked.push('external');return route.abort();}
      return route.continue();
    });
    await page.goto(origin+'/ceshi/');
    await page.getByRole('heading',{name:'测试列表',exact:true}).waitFor();
    await page.getByTestId('EF_QUIZ_EXISTING_DEV_CESHI_BUILD').waitFor();
    await page.getByTestId('quiz-personality-card').waitFor();
    assert.equal(await page.getByTestId('quiz-account-read').count(),0);
    const q=part=>page.getByTestId('kindness-'+part);
    await page.getByTestId('quiz-kindness-start').click();
    assert.equal(await q('next').isEnabled(),false);
    for(const [i,a] of ['D','D','D','A','A'].entries()){
      assert.equal(await q('progress').textContent(),(i+1)+' / 5');
      await q('answer-'+a).click();
      await q('next').click();
    }
    await q('result-D').waitFor();
    assert.equal(await q('result-A').count(),0);
    await q('return').click();
    await page.getByTestId('quiz-account-intro').click();
    await page.getByTestId('quiz-account-start').click();
    assert.equal(await page.getByTestId('quiz-account-progress').textContent(),'1 / 93');
    assert.deepEqual(blocked,[]);
    console.log('Five-question no-SMS preview: PASS; original questionnaire reaches question 1; no service calls.');
  }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{server.close();console.error(e.name+': '+e.message);process.exitCode=1;});
