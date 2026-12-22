import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeDatedMeetingObservation as classify} from './datedMeetingObservation.mjs';
import {recognizeExplicitMeetingCorrection as correct} from './explicitMeetingCorrection.mjs';
const now=Date.parse('2026-12-20T05:30Z');
test('a natural retelling and subsequent factual correction retain the same Beijing event date',()=>{
 const first=classify('昨天下午开组会，我刚说完，大家都没接话。我一下就想，是不是我讲得不清楚。',now);
 const second=correct('哎我刚想起来，昨天那场会其实有人回我，是我当时没听见。',now);
 assert.deepEqual(second?.reference,{eventDay:first?.eventDay,eventKey:first?.eventKey});
 assert.equal(first?.eventDay,'2026-12-19');
 assert.equal(second?.replacementFact,'reply-received');
});
test('ambiguous, hypothetical and quoted statements are not stored as facts',()=>{
 for(const s of ['昨天下午开组会，我刚说完，大家都没接话。','昨天下午开组会，我刚说完，大家都没接话。我当时就想他们可能没听见。',
   '昨天下午开组会，我刚说完，大家都没接话。我朋友说是不是我没讲清楚。'])
  assert.equal(classify(s,now),null);
 for(const s of ['我刚想起来，那场会其实有人回我。','我刚想起来，昨天那场会可能有人回我。',
   '我刚想起来，昨天那场会有人说有人回我。','我刚想起来，昨天那场会如果有人回我就好了。'])
  assert.equal(correct(s,now),null);
});
