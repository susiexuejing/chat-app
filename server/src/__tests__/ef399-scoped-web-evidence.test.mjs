import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, readdirSync, readFileSync, chmodSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EF399_WEB_EVIDENCE_INPUTS,makeEf399ScopedWebEvidence} from './loadEf399ScopedWebEvidence.mjs';
function check(fn) {
 const dir=mkdtempSync(join(tmpdir(),'ef399-prepare-test-'));
 let time=500;
 try{
 const mk=(settings={})=>makeEf399ScopedWebEvidence({
  NODE_ENV:'development',EF399_QA_WEB_EVIDENCE:'1',EF399_QA_WEB_EVIDENCE_DIR:dir,
  EF399_DEV_FREEFORM_UNTIL_MS:'1500',...settings},o=>o==='paired',()=>time);
 fn({dir,mk,advance:()=>time=1501,names:()=>readdirSync(dir)});
 }finally{rmSync(dir,{recursive:true,force:true});}
}
const req={owner:'paired',turn:'one',message:EF399_WEB_EVIDENCE_INPUTS[0],assistantHistory:[]};
test('default or production mode never stores content',()=>check(({mk,names})=>{
 for(const cfg of [{NODE_ENV:'production'},{EF399_QA_WEB_EVIDENCE:undefined}])mk(cfg).sent(req);
 assert.deepEqual(names(),[]);
}));
test('requires the paired test session, exact synthetic message and private directory',()=>check(({mk,dir,names})=>{
 const c=mk();c.sent({...req,owner:'other'});c.sent({...req,message:'free text'});chmodSync(dir,0o755);c.sent(req);
 assert.deepEqual(names(),[]);
}));
test('records exact plain final without identity; rejects duplicate and mixed analysis',()=>check(({mk,dir,names})=>{
 const c=mk();c.sent(req);c.sent(req);
 c.final({owner:'paired',turn:'one',complete:true,content:'提醒：「今晚记得备份照片。」'});
 c.final({owner:'paired',turn:'one',complete:true,content:'不覆盖'});
 const next={owner:'paired',turn:'two',message:EF399_WEB_EVIDENCE_INPUTS[1],assistantHistory:['提醒：「今晚记得备份照片。」']};c.sent(next);
 c.final({owner:'paired',turn:'two',complete:true,content:'<think>private analysis</think>好。'});
 assert.deepEqual(names().sort(),['1-final.json','1-sent.json','2-final.json','2-sent.json']);
 assert.deepEqual(JSON.parse(readFileSync(join(dir,'1-final.json'),'utf8')),{sequence:1,turn:'one',complete:true,text:'提醒：「今晚记得备份照片。」'});
 assert.deepEqual(JSON.parse(readFileSync(join(dir,'2-final.json'),'utf8')),{sequence:2,turn:'two',complete:false});
}));
test('expiration prevents writing further content',()=>check(({mk,advance,names})=>{
 const c=mk();advance();c.sent(req);assert.deepEqual(names(),[]);
}));
