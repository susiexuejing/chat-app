import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerModelRelay} from './owner-model-relay.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const req={requestId:id(2)}, peer=Object.freeze({opaque:1});
const scope={active:true,fixture:true,owner:'dev-a',session:'fixture-a-1',conversation:id(1),requestId:id(2),
 text:'下雨了，我把伞落在门口了。',history:[{role:'assistant',content:'我在。'}]};
const signal=new AbortController().signal;
function create({proof=peer,modify=(s)=>s,changeOn=0,approval='dev-a',...opts}={}){
 let seen=0,sent=0,book=0;
 return {handle:createOwnerModelRelay({enabled:true,environment:'DEV',
  isVerifiedPrivatePeer:async x=>x===proof,
  resolvePending:async()=>++seen===changeOn?modify(scope):modify===null?null:scope,
  resolveApproval:async()=>({owner:approval,config:{owner:approval}}),
  createSender:d=>async input=>{
   if(!await d.resolveApproval(input.verifiedSession))return {status:'closed'};
   book++;
   if(!await d.revalidate(input.verifiedSession,scope.owner))return {status:'closed'};
   return d.dispatch();
  },
  guardedDispatch:()=>assert.fail('simulation uses fake owner-side sender'),
  dispatchProvider:async()=>{sent++;return {status:'mocked-call'};},...opts}),stats:()=>({seen,book,sent})};
}
for(const [label,ctx,message,usedPeer=peer] of [
 ['default off',{enabled:false},req],
 ['production',{environment:'PROD'},req],
 ['not internal',{},req,{}],
 ['browser-supplied prompt',{}, {...req,text:'不要接受'},peer],
 ['browser-supplied owner',{}, {...req,owner:'dev-a'},peer],
 ['missing logged-in fixture',{modify:null},req],
 ['wrong approval owner',{approval:'dev-b'},req],
 ['changed account before reservation',{changeOn:2,modify:s=>({...s,owner:'dev-b'})},req],
]){
 test(label+' cannot reserve or send',async()=>{
  const h=create(ctx);const result=await h.handle(usedPeer,message,signal);
  assert.notEqual(result.status,'mocked-call');assert.equal(h.stats().sent,0);assert.equal(h.stats().book,0);
 });
}
test('changed context immediately before dispatch declines without sending',async()=>{
 const h=create({changeOn:3,modify:s=>({...s,history:[{role:'assistant',content:'other'}]})});
 assert.notEqual((await h.handle(peer,req,signal)).status,'mocked-call');
 assert.equal(h.stats().book,1);assert.equal(h.stats().sent,0);
});
test('current admitted pending turn may send via owner-side guard, only once per dispatch',async()=>{
 const h=create();assert.equal((await h.handle(peer,req,signal)).status,'mocked-call');
 assert.equal(h.stats().book,1);assert.equal(h.stats().sent,1);
});
