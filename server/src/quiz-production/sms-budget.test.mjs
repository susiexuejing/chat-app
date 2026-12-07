import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RESERVE_PRODUCTION_SEND,withProductionSmsBudget} from './sms-budget.mjs';
const input={phone:'+8613200000000'};
function fixture(){
  const queries=[];let calls=0,checks=0,active=true,result=true,throws=false;
  const budget=withProductionSmsBudget({
    db:{async query(...parts){queries.push(parts);return {rows:[{reserved:result}]};}},
    provider:{async send(){calls++;if(throws)throw Error('fixture');return {status:'pending'};},async verify(){checks++;return {status:'verified'};}},
    budgetKey:Buffer.alloc(32,125),isActive:()=>active,
  });
  return {budget,queries,calls:()=>calls,checks:()=>checks,active:v=>active=v,reserved:v=>result=v,throw:v=>throws=v};
}
test('disabled and invalid requests never reserve or dispatch',async()=>{
  const f=fixture();
  assert.equal((await f.budget.send({phone:'invalid'})).status,'not-verified');
  f.active(false);
  assert.equal((await f.budget.send(input)).status,'not-verified');
  assert.equal((await f.budget.verify(input)).status,'not-verified');
  assert.deepEqual([f.queries.length,f.calls(),f.checks()],[0,0,0]);
});
test('budget receives only a keyed digest; denial never reaches provider',async()=>{
  const f=fixture();f.reserved(false);
  assert.equal((await f.budget.send(input)).status,'not-verified');
  assert.equal(f.calls(),0);
  assert.equal(f.queries[0][0],RESERVE_PRODUCTION_SEND);
  assert.match(f.queries[0][1][0],/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(f.queries),/13200000000/);
});
test('provider failure does not retry, refund, or expose details',async()=>{
  const f=fixture();f.throw(true);
  assert.deepEqual(await f.budget.send(input),{status:'not-verified'});
  assert.equal(f.queries.length,1);assert.equal(f.calls(),1);
  assert.equal((await f.budget.verify(input)).status,'verified');
  assert.equal(f.queries.length,1);
});

test('an activation turned off during reservation prevents provider dispatch',async()=>{
  let active=true,dispatches=0;
  const budget=withProductionSmsBudget({
    db:{async query(){active=false;return {rows:[{reserved:true}]};}},
    provider:{async send(){dispatches++;},async verify(){}},
    budgetKey:Buffer.alloc(32,125),isActive:()=>active,
  });
  assert.deepEqual(await budget.send(input),{status:'not-verified'});
  assert.equal(dispatches,0);
});
