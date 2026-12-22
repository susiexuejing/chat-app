import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveEventDay as resolve} from './eventDay.mjs';
test('uses Beijing day immediately before and after midnight rather than UTC',()=>{
  assert.equal(resolve('昨天',Date.parse('2026-12-19T15:59:59Z')),'2026-12-18');
  assert.equal(resolve('昨天',Date.parse('2026-12-19T16:00:00Z')),'2026-12-19');
});
test('calendar arithmetic crosses year boundary without guessing',()=>{
  assert.equal(resolve('前天',Date.parse('2026-12-31T16:01Z')),'2026-12-30');
});
test('validated absolute dates work; vague text and invalid days return null',()=>{
  assert.equal(resolve('2028-02-29'), '2028-02-29');
  for(const v of ['2026-02-29','那次','上周某天','',undefined]) assert.equal(resolve(v,Date.now()),null);
  assert.equal(resolve('昨天',NaN),null);
});
