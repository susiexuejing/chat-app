import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountVisibleTurnBook as create} from './accountVisibleTurnBook.mjs';
const A={owner:'A',thread:'one',session:'a'};
const reply={requestId:'first',userText:'刚到家。',reply:'嗯。',verdict:'complete-visible',captureConfirmed:true};
test('pending text stays absent until the same account, session and chat acknowledges it',()=>{
 const b=create({now:()=>100});
 assert.equal(b.stage(A,reply),true);assert.deepEqual(b.read(A),[]);assert.equal(b.previous(A),null);
 for(const override of [{owner:'B'},{thread:'two'},{session:'a-new'}])assert.equal(b.acknowledge({...A,...override},reply.requestId),false);
 assert.equal(b.acknowledge(A,'unknown'),false);assert.equal(b.acknowledge(A,'first'),true);
 assert.equal(b.read(A)[0].reply,'嗯。');
 assert.equal(b.previous(A).captureConfirmed,true);
});
test('stale, incomplete and superseded turns cannot be added by an acknowledgment',()=>{
 let now=30;const b=create({now:()=>now});
 assert.equal(b.stage(A,{...reply,verdict:'truncated'}),false);
 b.stage(A,reply);b.stage(A,{...reply,requestId:'second'});assert.equal(b.acknowledge(A,'first'),false);
 now+=16*60*1000;assert.equal(b.acknowledge(A,'second'),false);assert.deepEqual(b.read(A),[]);
});
test('clearing on logout removes the conversation without affecting an unrelated account',()=>{
 const b=create(), B={owner:'B',thread:'one',session:'b'};
 for(const s of [A,B]){b.stage(s,reply);b.acknowledge(s,'first');}
 b.clear(A);assert.deepEqual(b.read(A),[]);assert.equal(b.read(B).length,1);
});
