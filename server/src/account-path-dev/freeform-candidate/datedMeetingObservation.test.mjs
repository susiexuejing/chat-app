import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeDatedMeetingObservation as read} from './datedMeetingObservation.mjs';
const now=Date.parse('2026-12-18T16:01Z');
test('dated first-person experience has the same event key as the correction, no raw transcript',()=>{
 const result=read('昨天会上，我说完没人接话。我就想是不是我说错了。',now);
 assert.deepEqual(result,{eventDay:'2026-12-18',eventKey:'meeting',patternKey:'carry-responsibility-first',
   summary:{context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:null}});
 assert.equal(read('前天会上我发言后没有人回复，我第一反应是自己是不是说错了。',now).eventDay,'2026-12-17');
});
test('does not save casual chatter, third-party speech, unresolved event dates or a correction as a new path',()=>{
 for(const text of ['今天好累','她说昨天会上，我说完没人接话。我就想是不是我说错了。','上次会上我说完没人接话，我就想是不是我说错了','昨天那场会，其实有人回复','昨天会上我说完有人回应，我很开心','昨天会上，我说完没人接话。'])
   assert.equal(read(text,now),null);
});
