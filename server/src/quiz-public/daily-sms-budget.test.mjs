import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DAILY_RESERVATION_SQL,withDevDailySmsBudget} from './daily-sms-budget.mjs';
const phone='+8613200000000';
const other='+8613300000000';
function fixture() {
  const rows=new Map();
  let day='2026-12-06', active=true, calls=0, verifies=0, reserves=0, providerError=false, dbError=false;
  const db={async query(q){
    assert.equal(q,DAILY_RESERVATION_SQL);
    reserves++;
    if(dbError) throw Error('synthetic storage unavailable');
    const n=rows.get(day)??0;
    if(n===3)return {rows:[{reserved:false}]};
    rows.set(day,n+1);return {rows:[{reserved:true}]};
  }};
  const provider={
    async send(){calls++;if(providerError)throw Error('synthetic uncertain send');return {status:'accepted'};},
    async verify(){verifies++;return {status:'pass'};},
  };
  return {wrap:()=>withDevDailySmsBudget({db,provider,isActive:()=>active,isAllowed:n=>n===phone}),
    changeDay:v=>day=v,disable:()=>active=false,failProvider:()=>providerError=true,failDb:()=>dbError=true,
    counts:()=>({calls,verifies,reserves})};
}
test('two runtime instances share the three-send ceiling and a restart does not reset it',async()=>{
  const f=fixture(), a=f.wrap(), b=f.wrap();
  const replies=await Promise.all([a,b,a,b,b].map(w=>w.send({phone})));
  assert.equal(replies.filter(r=>r.status==='accepted').length,3);
  assert.equal((await f.wrap().send({phone})).status,'not-verified');
  assert.equal(f.counts().calls,3);
});
test('new Beijing day still permits a previously approved phone',async()=>{
  const f=fixture(),w=f.wrap();
  for(let i=0;i<3;i++)await w.send({phone});
  f.changeDay('2026-12-07');
  assert.equal((await w.send({phone})).status,'accepted');
});
test('unregistered numbers and inactive gate do not reserve or dispatch',async()=>{
  const f=fixture(),w=f.wrap();
  await w.send({phone:other}); await w.verify({phone:other});
  f.disable(); await w.send({phone}); await w.verify({phone});
  assert.deepEqual(f.counts(),{calls:0,verifies:0,reserves:0});
});
test('a possibly charged failed dispatch is counted and not retried',async()=>{
  const f=fixture(),w=f.wrap();f.failProvider();
  for(let i=0;i<4;i++)assert.equal((await w.send({phone})).status,'not-verified');
  assert.equal(f.counts().calls,3);
});
test('storage outage fails closed and verification does not consume a send',async()=>{
  const f=fixture(),w=f.wrap(); f.failDb();
  assert.equal((await w.send({phone})).status,'not-verified');
  assert.equal((await w.verify({phone})).status,'pass');
  assert.deepEqual(f.counts(),{calls:0,verifies:1,reserves:1});
});
