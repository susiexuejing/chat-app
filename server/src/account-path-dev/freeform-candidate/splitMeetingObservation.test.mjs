import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeSplitMeetingObservation as read} from './splitMeetingObservation.mjs';
const now=Date.parse('2026-12-19T16:02Z');
const previous={owner:'A',thread:'one',visibility:'shown',captureConfirmed:true,sentAt:Date.parse('2026-12-19T15:59Z'),
 userText:'昨天会上，我说完没人接话。'};
const scope={owner:'A',thread:'one',previous};
const input='刚才说的那场会，我当时先想，是不是我说错了。';
test('takes the volunteered reaction only from the same immediately preceding opted-in turn',()=>{
 const evidence=read(input,now,scope);
 assert.equal(evidence.eventDay,'2026-12-18'); // “昨天” belongs to turn 1, before Beijing midnight
 assert.equal(evidence.summary.reaction,'questioned-own-words');
 assert.equal(evidence.summary.followThrough,null);
});
test('different scopes, topic switch, unshown response, disabled consent and stale fragments cannot be combined',()=>{
 for (const x of [{owner:'B'},{thread:'two'},{captureConfirmed:false},{visibility:'pending'},
   {sentAt:now-16*60*1000},{userText:'对了，冰箱还差一盒牛奶。'}])
   assert.equal(read(input,now,{...scope,previous:{...previous,...x}}),null);
 assert.equal(read('对了，冰箱还差一盒牛奶。',now,scope),null);
 assert.equal(read('我是不是做错了？',now,scope),null);
});
