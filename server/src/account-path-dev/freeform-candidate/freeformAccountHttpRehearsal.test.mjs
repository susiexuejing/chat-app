import test from 'node:test';
import assert from 'node:assert/strict';
import {createStandingFactCorrectionHook} from './standing-fact-correction-hook.mjs';
import {selectLatestGroundedExperience} from './grounded-experience-spans.mjs';
import {pendingPathsPg} from './pending-pg.mjs';
import {combinePendingView} from './pending-view.mjs';
import pathClient from '../../../../client/features/account-path-dev/accountPathRehearsalClient.js';
import accountClient from '../../../../client/features/account-freeform-candidate/accountFreeformClient.js';
import {composeVisibleFreeformAccount} from './composeVisibleFreeformAccount.mjs';
import {createDevPathTransport} from './overlay/pathTransport.mjs';
import {composeQuizAndPath} from './overlay/accountDispatch.mjs';

const base='/ceshi/api/auth/v1/chat-path';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function setup(enabled,reply='嗯，那就先记无糖牛奶。'){
 const payloads=[];
 const session={A:{owner:'a',session:'a-session',thread:'a-thread'},B:{owner:'b',session:'b-session',thread:'b-thread'}};
 const account=composeVisibleFreeformAccount({enabled,environment:'DEV',resolveScope:async auth=>Object.values(session).find(s=>s===auth),
  reserve:async()=> 'admitted',onUsage:()=>{},transaction:async()=>assert.fail('mock rehearsal requests no path writes'),
  sendAdmitted:async payload=>{payloads.push(payload);return {choices:[{finish_reason:'stop',message:{role:'assistant',content:reply}}]};}});
 const dispatchPath=createDevPathTransport({enabled:true,enableAccountTurn:enabled,
  ...(account??{}),resolveExistingSession:async key=>session[key]??null,
  authorizeFixtureAccount:async auth=>Object.values(session).includes(auth),
  store:{listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'updated'}),unlinkObservation:async()=>({status:'unlinked'})},
 });
 const legacy=(req,verified)=>({http:200,body:{legacy:true,path:req.path,verified}});
 const dispatch=composeQuizAndPath({dispatchQuiz:legacy,dispatchPath,enablePath:true,enableAccountTurn:enabled});
 const post=(path,key,fields)=>dispatch({method:'POST',path,headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn',cookie:key,'content-type':'application/json'},rawBody:JSON.stringify(fields)},true);
 return {payloads,reply,post,dispatch};
}
test('existing account dispatch + authenticated turn + display receipt + next mock payload',async()=>{
 const x=setup(true);
 const first='回家路上买盒无糖牛奶，帮我记一下。';
 assert.equal((await x.post(base+'/turn','A',{requestId:id(1),text:first,consent:false})).body.reply,x.reply);
 assert.equal((await x.post(base+'/turn/shown','B',{requestId:id(1)})).http,409);
 assert.equal((await x.post(base+'/turn/shown','A',{requestId:id(1)})).body.status,'shown');
 assert.equal(x.payloads.length,1);
 await x.post(base+'/turn','A',{requestId:id(2),text:'对，别买成有糖的。',consent:false});
 assert.deepEqual(x.payloads[1].history,[{role:'user',content:first},{role:'assistant',content:x.reply}]);
});
test('lost confirmation of a visible short reply can retry without duplicating history',async()=>{
 const x=setup(true,'我在');
 const first='我今天有点累，不想分析。';
 const second='你还在就好。';
 const reply='我在';
 const body={requestId:id(4)};
 const calls=[];
 let firstReceipt=true;
 const send=accountClient.createAccountFreeformClient({enabled:true,environment:'DEV',origin:'https://dev.douhaoyu.cn',
  request:async(path,{body:json})=>{
   const data=JSON.parse(json);
   calls.push(path);
   const result=await x.post(path,'A',data);
   if(path===base+'/turn/shown'&&firstReceipt){
    firstReceipt=false;
    assert.equal(result.body.status,'shown');
    throw Error('receipt response lost');
   }
   return {ok:result.http===200,status:result.http,json:async()=>result.body};
  }});
 const result=await send({...body,text:first,consent:false});
 assert.equal(result.reply,reply);
 assert.equal(await send.acknowledgeShown(body.requestId),false);
 assert.equal(await send.acknowledgeShown(body.requestId),true);
 assert.equal(x.payloads.length,1);
 assert.deepEqual(calls,[base+'/turn',base+'/turn/shown',base+'/turn/shown']);
 await send({requestId:id(5),text:second,consent:false});
 assert.deepEqual(x.payloads[1].history,[{role:'user',content:first},{role:'assistant',content:reply}]);
});
test('rollback flag closes both new routes and does not intercept legacy report',async()=>{
 const x=setup(false);
 assert.equal((await x.post(base+'/turn','A',{requestId:id(1),text:'你好',consent:false})).http,404);
 assert.equal((await x.post(base+'/turn/shown','A',{requestId:id(1)})).http,404);
 const report='/ceshi/api/auth/v1/result';
 assert.deepEqual((await x.dispatch({method:'GET',path:report},true)).body,{legacy:true,path:report,verified:true});
 assert.equal(x.payloads.length,0);
});

test('preview receipt can retry without resending chat or writing a path',async()=>{
 const operations=[];
 const thread=id(11),requestId=id(12),previewId=id(13);
 const reply=(data,status=200)=>({ok:status===200,status,json:async()=>data});
 let receiptAttempts=0;
 const send=accountClient.createAccountFreeformClient({enabled:true,environment:'DEV',origin:'https://dev.douhaoyu.cn',
  threadAware:true,previewsEnabled:true,request:async(path,{body})=>{
   assert.equal(path,base+'/turn');
   const data=JSON.parse(body);
   operations.push(data.operation??'chat');
   if(data.operation==='start')return reply({status:'ready',conversation:thread});
   if(data.operation==='preview-shown'){
    assert.deepEqual(data,{operation:'preview-shown',conversation:thread,replyId:requestId,previewId});
    return ++receiptAttempts===1?reply({},503):reply({status:'preview-shown'});
   }
   if(data.operation==='accept-preview')return reply({status:'saved'});
   return reply({status:'complete',requestId,reply:'我在',pathPreview:{
    status:'unsaved',conversation:thread,replyId:requestId,previewId,event:'弄裂了借来的碟子',reaction:'想先道歉'
   }});
  }});
 assert.equal(await send.startConversation(),true);
 const result=await send({text:'我把借来的碟子弄裂了，想先道个歉。',requestId,consent:true});
 assert.equal(result.reply,'我在');
 assert.equal(result.pathPreview?.previewId,previewId);
 assert.equal(await send.acknowledgePreview(previewId),false);
 assert.equal(await send.confirmPreview(previewId),'not-current');
 assert.equal(await send.acknowledgePreview(previewId),true);
 assert.deepEqual(operations,['start','chat','preview-shown','preview-shown']);
 assert.equal(await send.confirmPreview(previewId),'saved');
 assert.equal(await send.confirmPreview(previewId),'not-current');
 assert.deepEqual(operations,['start','chat','preview-shown','preview-shown','accept-preview']);
});

test('unlinked owned path is readable without becoming a correction anchor',async()=>{
 const owner=id(21),record=id(22),origin=id(23),note='下次先道歉。';
 const proof={browserDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)};
 const db=pendingPathsPg({async query(sql,args){
  assert.equal(args[0],proof.browserDigest);
  assert.equal(args[1],proof.sessionDigest);
  if(args.length===3){
   assert.equal(args[2],origin);
   assert.match(sql,/o\.unlinked_at IS NULL/);
   return {rows:[]};
  }
  assert.match(sql,/WHERE account_id=s\.account_id ORDER BY unlinked_at IS NOT NULL/);
  return {rows:[{owner,id:record,event:'弄裂了借来的碟子',reaction:'想先道歉',note,revision:3,unlinked:true}]};
 }});
 const loaded=await db.list(proof);
 assert.equal(loaded.status,'signed-in');
 const raw=combinePendingView({enabled:true,owner,legacy:{status:'signed-in',records:[]},pending:loaded.pending});
 const read=pathClient.createAccountPathRehearsalClient({enabled:true,environment:'DEV',origin:'https://dev.douhaoyu.cn',
  request:async(path,o)=>{
   assert.equal(path,base);assert.equal(o.method,'GET');
   return {ok:true,json:async()=>raw};
  }});
 const decoded=await read.list();
 assert.equal(decoded.pendingRecords[0].id,record);
 assert.equal(decoded.pendingRecords[0].note,note);
 assert.equal(decoded.pendingRecords[0].unlinked,true);
 assert.deepEqual(decoded.records,[]);
 assert.equal(await db.anchor(proof,origin),null);
});

test('casual factual correction keeps the original record, and a stale anchor cannot write',async()=>{
 const owner=id(51),thread=id(52),source=id(53),record=id(54),reply=id(55);
 const scope={owner,thread,session:'fixture-session',capture:true,active:true};
 const shown={requestId:reply,owner,thread,visibility:'shown',verdict:'complete-visible',captureConfirmed:true};
 let clock=1000,writes=0;
 const hook=createStandingFactCorrectionHook({enabled:true,environment:'DEV',now:()=>clock,
  resolveScope:async()=>scope,currentShown:async()=>reply,transaction:fn=>fn({}),
  pathAdapter:()=>({
   anchor:async(_proof,origin)=>{
    assert.equal(origin,source);
    return {id:record,account:owner,event:'弄裂了借来的杯子',revision:4,linked:true};
   },
   correct:async(_proof,origin,patch)=>{
    writes++;
    assert.equal(origin,source);
    assert.deepEqual(patch,{kind:'update-original',id:record,expectedRevision:4,patch:{event:'弄裂了借来的碟子'}});
    return {status:'updated',id:record};
   }
  })});
 assert.equal(hook.remember(scope,source,{status:'saved',id:record}),true);
 clock+=119999;
 assert.equal((await hook.afterShown({},scope,{...shown,userText:'可能不是杯子，是碟子。'})).status,'not-current');
 assert.equal((await hook.afterShown({},scope,{...shown,userText:'刚说错了，不是杯子，是碟子。'})).id,record);
 clock++;
 assert.equal((await hook.afterShown({},scope,{...shown,userText:'刚说错了，不是杯子，是碟子。'})).status,'not-current');
 assert.equal(writes,1);
});

test('chat start distinguishes login from deliberately indistinguishable availability results',async()=>{
 const fakeAuth={test:true};
 const dataStub={listPaths:async()=>({status:'signed-in',records:[]}),editNote:async()=>({status:'updated'}),unlinkObservation:async()=>({status:'unlinked'})};
 async function tryStart({enabled=true,loggedIn=true,allowed=true,origin='https://dev.douhaoyu.cn'}={}){
  const transport=createDevPathTransport({enabled:true,enableAccountTurn:enabled,store:dataStub,
   resolveExistingSession:async()=>loggedIn?fakeAuth:null,authorizeFixtureAccount:async()=>allowed,
   accountConversation:async(_auth,mode)=>{
    assert.equal(mode,'start');
    return {status:'ready',conversation:id(71)};
   }});
  const send=accountClient.createAccountFreeformClient({enabled:true,environment:'DEV',origin:'https://dev.douhaoyu.cn',
   threadAware:true,request:async(path,{method,body})=>{
    const res=await transport({method,url:path,rawBody:body,headers:{host:'dev.douhaoyu.cn',origin,cookie:'fixture','content-type':'application/json'}},true);
    return {ok:res.http===200,status:res.http,json:async()=>res.body};
   }});
  return send.startConversationStatus();
 }
 assert.equal(await tryStart({enabled:false}),'not-available');
 assert.equal(await tryStart({allowed:false}),'not-available');
 assert.equal(await tryStart({loggedIn:false}),'login-required');
 assert.equal(await tryStart({origin:'https://example.invalid'}),'not-permitted');
 assert.equal(await tryStart(),'ready');
});

test('a clear recent event cannot cause a path offer when the user only wants to chat',()=>{
 const scope={owner:'fixture',thread:'same-thread',session:'same-session',active:true,capture:true};
 const event='今天路上淋雨了。',reaction='我先把湿外套拿去晾。';
 const user=text=>({...scope,source:'user',id:id(81),text});
 assert.ok(selectLatestGroundedExperience({scope,current:user(event+reaction)}));
 assert.ok(selectLatestGroundedExperience({scope,current:user(event+reaction+'朋友说「别把这段记下来」，那是她的想法。')}));
 for(const boundary of ['我就想聊聊。','先别急着帮我记。','我不想分析。','别替我记下。','这个不要放到我的路径里。','别把这段记下来。']){
  assert.equal(selectLatestGroundedExperience({scope,current:user(event+reaction+boundary)}),null);
  assert.equal(selectLatestGroundedExperience({scope,current:user(reaction),
   previous:{...user(event+boundary),id:id(82),shown:true}}),null);
 }
});
