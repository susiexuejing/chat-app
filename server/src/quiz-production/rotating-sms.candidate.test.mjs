import assert from 'node:assert/strict';
import test from 'node:test';
import {createRotatingProductionSms} from './rotating-sms.candidate.mjs';

const phone='+8613800000000', outId='a'.repeat(32);
const send={phone,outId,ttlSeconds:300}, verify={phone,outId,code:'123456'};
function fixture(){
 let time=0, calls=0, active=true, failure=null;
 const seen=[];
 class Options{constructor(fields){Object.assign(this,fields);}}
 class Client{
  constructor(config){this.id=config.accessKeyId;}
  async sendSmsVerifyCodeWithOptions(r){seen.push([this.id,'send',r.schemeName,r.outId]);if(failure==='send')throw new Error('ambiguous');return reply(r);}
  async checkSmsVerifyCodeWithOptions(r){seen.push([this.id,'verify',r.schemeName,r.outId]);return reply(r);}
 }
 const reply=r=>({statusCode:200,body:{success:true,code:'OK',model:{outId:r.outId,verifyResult:'PASS'}}});
 const sms=createRotatingProductionSms({
  config:{scheme:'fixture',sign:'fixture',template:'fixture',active:()=>active},
  now:()=>time,
  loadCredentials:async({signal})=>{
   assert.equal(signal.aborted,false);
   calls++;
   if(failure==='source')throw new Error('do not expose provider error');
   return {keyId:String(calls),keySecret:'mock',token:'mock',expiresAt:failure==='expiry'?time:time+300_000};
  },
  loadSdk:()=>({default:Client,Config:Options,RetryOptions:Options,RuntimeOptions:Options,
   SendSmsVerifyCodeRequest:Options,CheckSmsVerifyCodeRequest:Options}),
 });
 return {sms,seen,calls:()=>calls,at:x=>{time=x;},fail:x=>{failure=x;},deactivate:()=>{active=false;}};
}
test('credential rollover keeps the same scheme and challenge, and concurrent callers share one refresh',async()=>{
 const f=fixture();
 assert.deepEqual(await f.sms.send(send),{status:'accepted',outId});
 f.at(245_000);
 const [verification,health]=await Promise.all([f.sms.verify(verify),f.sms.health()]);
 assert.deepEqual(verification,{status:'pass',outId});
 assert.deepEqual(health,{status:'ready'});
 assert.equal(f.calls(),2);
 assert.deepEqual(f.seen,[['1','send','fixture',outId],['2','verify','fixture',outId]]);
});
test('SMS source failure reports unavailable and recovers without a provider replay',async()=>{
 const f=fixture();
 await f.sms.send(send);
 f.at(245_000); f.fail('source');
 assert.deepEqual(await f.sms.health(),{status:'unavailable'});
 assert.equal(await f.sms.verify(verify),null);
 assert.equal(f.calls(),2);
 assert.equal(f.seen.length,1);
 f.at(250_000); f.fail(null);
 assert.deepEqual(await f.sms.verify(verify),{status:'pass',outId});
 assert.equal(f.seen.length,2);
});
test('invalid expiry or disabled activation never invokes PNVS',async()=>{
 const f=fixture();
 f.fail('expiry');
 assert.equal(await f.sms.send(send),null);
 f.at(5_000);f.deactivate();
 assert.equal(await f.sms.send(send),null);
 assert.equal(f.calls(),1);
 assert.deepEqual(f.seen,[]);
});
test('an ambiguous send error never retries the vendor operation',async()=>{
 const f=fixture();
 f.fail('send');
 await assert.rejects(f.sms.send(send),/ambiguous/);
 assert.equal(f.calls(),1);
 assert.equal(f.seen.length,1);
});
