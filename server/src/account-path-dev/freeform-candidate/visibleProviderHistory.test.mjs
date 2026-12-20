import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVisibleProviderHistory as build} from './visibleProviderHistory.mjs';
const own={owner:'A',thread:'1'};
const shown={...own,visibility:'shown',verdict:'complete-visible',userText:'盖上盒子了吗',reply:'嗯。',note:'private note'};
test('retains displayed reply and input but never includes path notes or identifiers',()=>{
 assert.deepEqual(build([shown],own),[{role:'user',content:'盖上盒子了吗'},{role:'assistant',content:'嗯。'}]);
});
test('other accounts, other chats, failed replies, and unshown replies do not enter next turn',()=>{
 const bad=[{owner:'B'},{thread:'2'},{verdict:'truncated'},{verdict:'blocked'},{visibility:'pending'}];
 assert.deepEqual(build(bad.map(x=>({...shown,...x})),own),[]);
});
test('limits history to six complete pairs and fails closed without verified scope',()=>{
 const rows=Array.from({length:8},(_,i)=>({...shown,userText:String(i)}));
 const history=build(rows,own);assert.equal(history.length,12);assert.equal(history[0].content,'2');
 assert.deepEqual(build(rows,{}),[]);
});
