import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeExplicitMeetingCorrection as recognize} from './explicitMeetingCorrection.mjs';
const now=Date.parse('2026-12-18T16:01Z');
test('dated positive correction becomes only validated codes',()=>{
  assert.deepEqual(recognize('昨天那场会，其实有人回复',now),{reference:{eventDay:'2026-12-18',eventKey:'meeting'},replacementFact:'reply-received'});
});
test('undated, uncertain, negated and quoted descriptions do not produce a correction',()=>{
  for (const text of ['那场会，其实有人回复','昨天那场会，也许有人回复','昨天那场会，其实没有人回复','她说“昨天那场会，其实有人回复”','昨天那场会，其实有人回复？','昨天那场会，其实有人回复，但我不确定'])
    assert.equal(recognize(text,now),null);
});
