import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createChatHistoryPg,firstConversationTitle} from './chatHistoryPg.mjs';
import {bindAccountHistoryBoundary} from './accountHistoryBoundary.mjs';
import client from '../../../../client/features/account-freeform-candidate/accountFreeformClient.js';
import {createDevPathTransport} from './overlay/pathTransport.mjs';

const base='/ceshi/api/auth/v1/chat-path/turn';
const owner='00000000-0000-4000-8000-000000000001', outsider='00000000-0000-4000-8000-000000000002';
const oldThread='00000000-0000-4000-8000-000000000003', recent='00000000-0000-4000-8000-000000000004';
const reqId='00000000-0000-4000-8000-000000000005';
const origin='https://dev.douhaoyu.cn';
const entry={requestId:reqId,userText:'会后下楼走了一会儿。',assistantText:'  有出去走走，也好。\n'};

test('automatic title uses a concise first phrase without a provider call',()=>{
 assert.equal(firstConversationTitle('  下班路过面包店，才想起我挺想念他家的黄油卷。  '),'下班路过面包店');
 assert.equal(firstConversationTitle('🎨'.repeat(40)),'🎨'.repeat(23)+'…');
 assert.equal(firstConversationTitle('？！'),'聊天记录');
});

function makeRoute(history,apiVisits) {
 const accountConversation=bindAccountHistoryBoundary({history,delegate:async(_verified,op)=>{
   apiVisits.push(op);return {status:'not-found'};
 },resolveAccount:async verified=>{
   if(verified?.owner===owner||verified?.owner===outsider)return verified;
   return null;
 }});
 const transport=createDevPathTransport({enabled:true,enableAccountTurn:true,accountConversation,
   async resolveExistingSession(cookie){
     if(['owner-old','owner-new'].includes(cookie))return {owner,session:cookie};
     if(cookie==='other')return {owner:outsider,session:cookie};
     if(cookie==='unenrolled')return {owner,session:cookie};
     return null;
   },authorizeFixtureAccount:async auth=>auth.session!=='unenrolled',
   store:{listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>{},unlinkObservation:async()=>{}},
 });
 return (cookie,data,{trusted=true,from=origin}={})=>transport({method:'POST',url:base,
    headers:{host:'dev.douhaoyu.cn',origin:from,'content-type':'application/json',...(cookie===null?{}:{cookie})},
    rawBody:JSON.stringify(data)},trusted);
}

test('history routes fail closed when the DEV candidate is off or the caller is unauthorized',async()=>{
 const visits=[],send=makeRoute(undefined,visits);
 assert.equal((await send('owner-old',{operation:'latest'})).http,404);
 assert.deepEqual(visits,['latest']);
 const expected={list:0,append:0};
 const live=makeRoute({list:async()=>{expected.list++;return {status:'history',items:[]};}},[]);
 assert.equal((await live(null,{operation:'latest'})).http,401);
 assert.equal((await live('unenrolled',{operation:'latest'})).http,404);
 assert.equal((await live('owner-old',{operation:'latest'},{trusted:false})).http,404);
 assert.equal((await live('owner-old',{operation:'latest'},{from:'https://else.example'})).http,403);
 assert.equal((await live('owner-old',{operation:'latest',owner:outsider})).http,400);
 assert.deepEqual((await live('owner-old',{operation:'latest'})).body,{status:'latest',thread:null});
 assert.deepEqual(expected,{list:1,append:0});
});

const isolatedModule=process.env.EF403_PGLITE_MODULE;
test('durable history across DB reopen and login: explicit writes, account isolation, stable paging and rename',
 {skip:!isolatedModule},async()=>{
 const {PGlite}=await import(pathToFileURL(isolatedModule));
 const dir=await mkdtemp(join(tmpdir(),'ef403-history-db.'));
 let db;
 const open=async()=>{
   db=new PGlite(dir);await db.waitReady;
   return createChatHistoryPg({db,transaction:fn=>db.transaction(fn)});
 };
 try {
   let history=await open();
   await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');
   await db.exec(await readFile(new URL('./chat-history.postgres.candidate.sql',import.meta.url),'utf8'));
   await db.query('INSERT INTO ef_quiz_account_dev.account VALUES($1),($2)',[owner,outsider]);
   await db.exec('CREATE ROLE ef_quiz_account_qa_runtime; GRANT USAGE ON SCHEMA ef_quiz_account_dev TO ef_quiz_account_qa_runtime;');
   await db.exec(await readFile(new URL('./chat-history-runtime-acl.proposal.sql',import.meta.url),'utf8'));
   await db.exec('SET ROLE ef_quiz_account_qa_runtime;');
   let send=makeRoute(history,[]);
   assert.deepEqual((await send('owner-old',{operation:'latest'})).body,{status:'latest',thread:null});
   assert.equal((await db.query('SELECT count(*)::int AS n FROM ef_quiz_account_dev.chat_history_thread')).rows[0].n,0);
   assert.equal((await send('owner-old',{operation:'rename',conversation:oldThread,title:'还没发送'})).http,409);
   assert.equal((await history.append(owner,oldThread,entry)).status,'stored');
   assert.equal((await history.append(owner,oldThread,entry)).status,'stored');
   assert.equal((await history.append(owner,oldThread,{...entry,assistantText:'重复但不同'})).status,'not-current');
   assert.equal((await history.append(outsider,oldThread,entry)).status,'not-current');
   const large={...entry,userText:'🎨'.repeat(1200),assistantText:'🐟'.repeat(900)};
   assert.equal((await history.append(owner,recent,{...large,defaultTitle:'预先手动命名'})).status,'stored');
   assert.equal((await send('owner-old',{operation:'latest'})).body.thread.title,'预先手动命名');
   const changed=await send('owner-old',{operation:'rename',conversation:recent,title:'散步以后'});
   assert.deepEqual(changed.body,{status:'renamed',conversation:recent,title:'散步以后'});
   assert.equal((await send('other',{operation:'rename',conversation:recent,title:'不能改'})).http,409);
   assert.equal((await send('other',{operation:'read',conversation:recent,after:null})).http,409);
   assert.deepEqual((await send('other',{operation:'latest'})).body,{status:'latest',thread:null});
   assert.equal((await send('owner-old',{operation:'list',before:{id:outsider,updatedAt:'2026-12-28T01:12:00.000000Z',owner:outsider}})).http,400);
   await db.close();db=null;
   history=await open();
   await db.exec('SET ROLE ef_quiz_account_qa_runtime;');
   send=makeRoute(history,[]);
   const freshClient=client.createAccountFreeformClient({threadAware:true,enabled:true,environment:'DEV',origin,
      request:async(_url,opt)=>{
        const r=await send('owner-new',JSON.parse(opt.body));
        return {ok:r.http===200,status:r.http,json:async()=>r.body};
      }});
   const latest=await freshClient.history.latest();
   assert.equal(latest.thread.conversation,recent);
   assert.equal(latest.thread.title,'散步以后');
   assert.equal((await freshClient.history.read(latest.thread.conversation,null)).items[0].content,large.userText);
   assert.deepEqual((await send('owner-new',{operation:'list',before:null})).body.items.map(x=>x.conversation),[recent,oldThread]);
   assert.equal((await send('owner-new',{operation:'latest'})).body.thread.title,'散步以后');
   const a=(await send('owner-new',{operation:'read',conversation:recent,after:null})).body;
   assert.equal(a.items.length,1);
   assert.equal(a.items[0].role,'user');assert.equal(a.items[0].content,large.userText);
   const b=(await send('owner-new',{operation:'read',conversation:recent,after:a.next})).body;
   assert.equal(b.next,null);assert.equal(b.items.length,1);
   assert.equal(b.items[0].content,large.assistantText);
   const c=(await send('owner-new',{operation:'read',conversation:oldThread,after:null})).body;
   assert.deepEqual(c.items.map(x=>[x.role,x.content]),[['user',entry.userText],['assistant',entry.assistantText]]);
   assert.equal(c.title,'会后下楼走了一会儿');
   assert.equal(c.next,null);
 }finally{await db?.close();await rm(dir,{recursive:true,force:true});}
});
