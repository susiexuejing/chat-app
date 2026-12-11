import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,rm,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {addPinnedStandingModules,standingModulePins} from './standingDevModuleClosure.candidate.mjs';

test('staged standing module closure imports without including a provider or sender',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'ef399-overlay-qa.'));
  const stage=join(temp,'overlay');
  await mkdir(stage,{mode:0o700});
  try{
    await mkdir(join(stage,'src'),{mode:0o700});
    const rows=await addPinnedStandingModules(stage);
    const dir=join(stage,'src/account-path-dev');
    assert.equal(rows.length,8);
    assert.deepEqual((await readdir(dir)).sort(),Object.keys(standingModulePins).sort());
    const mod=await import(pathToFileURL(join(dir,'composeStandingDevPath.candidate.mjs')));
    const dispatch=await mod.composeStandingDevPath({dispatchQuiz:async()=>({http:200})});
    assert.equal((await dispatch({method:'GET',path:'/ceshi/api/auth/v1/chat-path'},true)).http,404);
    await assert.rejects(addPinnedStandingModules(stage),{code:'EEXIST'});
  }finally{await rm(temp,{recursive:true,force:true});}
});

test('staging refuses a symlinked source destination',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'ef399-overlay-qa.'));
  const stage=join(temp,'overlay');
  await mkdir(stage,{mode:0o700});
  try{
    await symlink(stage,join(stage,'src'));
    await assert.rejects(addPinnedStandingModules(stage),/invalid staged source root/);
    assert.deepEqual(await readdir(stage),['src']);
  }finally{await rm(temp,{recursive:true,force:true});}
});
