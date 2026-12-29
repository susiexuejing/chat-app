import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadOnlyHistory} from './readOnlyHistory.mjs';
function make(opts={}){
 let old=0,reads=0,check=0;
 const dispatch=createReadOnlyHistory({
  enabled:true,environment:'DEV',
  dispatchExisting:async()=>{old++;return {http:299}},
  resolveExistingSession:async c=>c==='session-a'?{user:'a'}:c==='session-b'?{user:'b'}:null,
  authorizeFixtureAccount:async()=>opts.fixture!==false,
  resolveAdmittedAccount:async p=>++check===2&&opts.revoke?null:{id:p.user},
  history:{
   list:async owner=>{reads++;return {status:'history',items:[{title:owner}]}},
   read:async (owner,id)=>{reads++;return owner===id?{status:'transcript',title:owner}:{status:'not-current'}},
  },...opts
 });
 const send=(data,cookie='session-a',trusted=true)=>dispatch({method:'POST',path:'/ceshi/api/auth/v1/chat-path/turn',headers:{host:'dev.douhaoyu.cn',origin:'https://dev.douhaoyu.cn','content-type':'application/json',cookie},rawBody:JSON.stringify(data)},trusted);
 return {send,old:()=>old,reads:()=>reads};
}
test('latest/list and detail stay on the authenticated owner',async()=>{
 const a=make();
 const latest=(await a.send({operation:'latest'})).body;
 assert.equal(latest.thread.title,'a');assert.equal(latest.readOnly,true);
 assert.equal((await a.send({operation:'read',conversation:'a',after:null})).body.readOnly,true);
 assert.equal((await a.send({operation:'list',before:null},'session-b')).body.items[0].title,'b');
 assert.equal((await a.send({operation:'read',conversation:'a',after:null},'session-b')).http,409);
});
test('guest, expired, unadmitted and untrusted ingress cannot load history',async()=>{
 for(const [fixture,cookie,trusted,expected] of [[true,'',true,401],[true,'expired',true,401],[false,'session-a',true,404],[true,'session-a',false,404]]){
  const a=make({fixture});
  assert.equal((await a.send({operation:'latest'},cookie,trusted)).http,expected);
  assert.equal(a.reads(),0);
 }
});
test('revocation during a read suppresses the result',async()=>{
 const a=make({revoke:true});
 assert.equal((await a.send({operation:'latest'})).http,401);
});
test('send, resume, rename and supplied owner are rejected before database access',async()=>{
 const a=make();
 for(const operation of ['send','resume','rename','start','__proto__'])assert.equal((await a.send({operation})).http,404);
 assert.equal((await a.send({operation:'latest',owner:'b'})).http,400);
 assert.equal(a.reads(),0);assert.equal(a.old(),0);
});
test('candidate remains off by default outside DEV',async()=>{
 const a=make({environment:'production'});
 assert.equal((await a.send({operation:'latest'})).http,299);
 assert.equal(a.reads(),0);
});
