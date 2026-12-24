import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestRepeatedResponse} from './repeated-response-hint-candidate.mjs';

const previous={owner:'fixture-owner',episodeId:'meeting-01',eventDay:'2026-11-13',event:'昨天开会时我最后一句没人接',reaction:'我先怀疑是不是自己说错了',saved:true,unlinked:false};
const current={owner:'fixture-owner',episodeId:'friend-02',eventDay:'2026-11-16',event:'朋友迟迟没回复我的消息',reaction:'我第一反应是想是不是我说错了',unlinked:false};
const input=(rest={})=>({owner:'fixture-owner',consent:true,current,stored:[previous],replyId:'only-this-reply',...rest});
test('grounded repeated-response hint is attached only to this reply',()=>{
 assert.deepEqual(suggestRepeatedResponse(input()),{anchor:'only-this-reply'});
});
test('no hint for the same episode, uncertain dates, or a different reaction',()=>{
 for(const changed of [
  {episodeId:previous.episodeId},
  {eventDay:undefined},
  {eventDay:previous.eventDay},
  {reaction:'我先出去走了走，还是有些焦虑'},
  {reaction:'我没有怀疑是不是自己说错了'},
  {reaction:'我先想，不是我说错了，她可能忙着呢'},
  {reaction:'我先想，不觉得我说错了'},
  {reaction:'我只是在想要不要问问，没有责怪自己'} ,
  {reaction:'如果下次我先怀疑是不是自己说错了'},
 ])assert.equal(suggestRepeatedResponse(input({current:{...current,...changed}})),null);
});
test('requires the same owner, a saved linked example, and consent',()=>{
 for(const changed of [{owner:'different-fixture'},{unlinked:true},{saved:false}])
  assert.equal(suggestRepeatedResponse(input({stored:[{...previous,...changed}]})),null);
 assert.equal(suggestRepeatedResponse(input({consent:false})),null);
});

test('two independently grounded events can share an event day',()=>{
 const morning={...previous,eventDay:current.eventDay,event:'早上开会时我最后一句没人接'};
 const later={...current,event:'晚上朋友迟迟没回复我的消息'};
 assert.deepEqual(suggestRepeatedResponse(input({stored:[morning],current:later})),{anchor:'only-this-reply'});
 assert.equal(suggestRepeatedResponse(input({stored:[morning],current:{...later,event:current.event}})),null);
 assert.equal(suggestRepeatedResponse(input({stored:[morning],current:{...later,episodeId:morning.episodeId}})),null);
 assert.equal(suggestRepeatedResponse(input({stored:[morning],current:{...later,event:'早上朋友迟迟没回复我的消息'}})),null);
});

test('rejects malformed event dates and episode identifiers without hiding valid leap days',()=>{
 for(const changed of [
  {eventDay:'2026-13-23'},{eventDay:'2026-02-29'},{eventDay:'2026-11-31'},
  {eventDay:['2026-11-16']},{episodeId:42},{episodeId:'  '},
 ])assert.equal(suggestRepeatedResponse(input({current:{...current,...changed}})),null);
 for(const changed of [{eventDay:'2026-10-32'},{episodeId:' '}])
  assert.equal(suggestRepeatedResponse(input({stored:[{...previous,...changed}]})),null);
 assert.deepEqual(suggestRepeatedResponse(input({current:{...current,eventDay:'2028-03-01'},stored:[{...previous,eventDay:'2028-02-29'}]})),{anchor:'only-this-reply'});
});

test('quoted or reported first-person reactions are not evidence about this user',()=>{
 const quoted='她说：“我当时先怀疑是不是自己说错了。”';
 const spoken='她说我当时先怀疑是不是自己说错了';
 const genuine='我先想是不是我说错了，她还没回。';
 for(const reaction of [quoted,spoken]){
  assert.equal(suggestRepeatedResponse(input({current:{...current,reaction}})),null);
  assert.equal(suggestRepeatedResponse(input({stored:[{...previous,reaction}]})),null);
 }
 assert.deepEqual(suggestRepeatedResponse(input({current:{...current,reaction:genuine}})),{anchor:'only-this-reply'});
});
