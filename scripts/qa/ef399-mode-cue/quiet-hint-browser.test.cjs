const test=require('node:test'), assert=require('node:assert/strict');
const {createServer}=require('node:http'), {readFile}=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fixture=`<!doctype html><meta charset="utf-8"><main id="chat"><div id="messages"></div><label>写下你想说的<input id="composer"></label><button id="switch">切换对话</button><button id="show">收到提示回执</button></main>
<script type="module">
import {selectQuietHint} from '/quiet.mjs';
let thread='a', cue=null;
const root=document.querySelector('#messages'), input=document.querySelector('#composer');
function display(){
 const reply={id: thread+'-reply', role:'assistant', delivery:'shown'};
 const current=selectQuietHint({thread,visible:[reply],recentCue:cue});
 const row=document.createElement('div');row.id='reply';row.textContent='嗯，我在。';root.replaceChildren(row);
 if(current){ const hint=document.createElement('p');hint.id='hint';hint.textContent=current.text;row.after(hint); }
}
document.querySelector('#switch').onclick=()=>{thread='b';display()};
document.querySelector('#show').onclick=()=>{cue={thread:'a',anchor:'a-reply'};display()};
input.addEventListener('input',()=>document.body.dataset.typed='true');
display();
document.body.dataset.ready='true';
</script>`;
test('real Chromium: cue stays under the reply without moving input focus, and disappears on thread switch',async t=>{
 const js=await readFile(__dirname+'/quiet-hint-placement.mjs');
 const server=createServer((req,res)=>{
  if(req.url==='/quiet.mjs'){res.setHeader('Content-Type','text/javascript');res.end(js);}
  else if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture);}
  else{res.statusCode=404;res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 t.after(async()=>{try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}});
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.waitForSelector('body[data-ready=true]');
 const input=page.getByRole('textbox');
 await input.fill('我还想打几个字');
 await page.evaluate(()=>document.querySelector('#show').click());
 assert.equal(await page.locator('#reply + #hint').textContent(),'这段经历和之前聊过的有点像。');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'composer');
 await page.keyboard.type('abc');
 assert.equal(await input.inputValue(),'我还想打几个字abc');
 assert.equal(await page.getByRole('dialog').count(),0);
 await page.getByRole('button',{name:'切换对话'}).click();
 assert.equal(await page.locator('#hint').count(),0);
 assert.equal(await page.getByRole('textbox').count(),1);
});
