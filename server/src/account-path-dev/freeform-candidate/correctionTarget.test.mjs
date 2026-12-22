import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveCorrectionTarget as resolve} from './correctionTarget.mjs';

const ref = {eventDay:'2026-12-18',eventKey:'standup'};
const old = {id:'old',revision:3,eventDay:'2026-12-18',eventKey:'standup',createdAt:'2026-12-19T01:00Z',linkState:'linked',correctionState:'open'};
const newer = {...old,id:'newer',eventDay:'2026-12-19'};
const miss = {status:'not-current'};
const match = {status:'resolved',id:'old',revision:3};
test('event day chooses the original even when both records were saved on the same day',()=>assert.deepEqual(resolve([old,newer],ref),match));
test('other event types on the same day are not candidates',()=>assert.deepEqual(resolve([old,{...old,id:'other',eventKey:'weekly-review'}],ref),match));
test('missing and impossible dates never fall back to save time',()=>{
  for (const eventDay of [undefined,'2026-02-30','2026-12-17','昨天']) assert.deepEqual(resolve([old],{...ref,eventDay}),miss);
});
test('two matching rows are ambiguous even when one is unlinked or already corrected',()=>{
  for (const change of [{},{linkState:'unlinked'},{correctionState:'closed'}]) assert.deepEqual(resolve([old,{...old,id:'other',...change}],ref),miss);
});
test('a single unlinked, closed, or unusable record is never selected',()=>{
  for (const change of [{linkState:'unlinked'},{correctionState:'closed'},{revision:0},{id:''}]) assert.deepEqual(resolve([{...old,...change}],ref),miss);
});
