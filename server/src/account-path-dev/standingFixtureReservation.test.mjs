import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,rmSync,mkdirSync,symlinkSync,writeFileSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createPrivateWindowClaim,createStandingFixtureReservation,createOperatorWindowReader} from './standingFixtureReservation.candidate.mjs';

const windowId='84be0c7a-e643-4c8e-8e32-f9cd3808ed3a';
const fixtureId='84be0c7a-e643-4c8e-8e32-f9cd3808ed3b';
const requestId='84be0c7a-e643-4c8e-8e32-f9cd3808ed3c';
const secondId='84be0c7a-e643-4c8e-8e32-f9cd3808ed3d';

test('one private receipt across two concurrent attempts and new runtime instances',async()=>{
  const root=mkdtempSync(join(tmpdir(),'ef399-budget-qa.'));
  try{
    const options={enabled:true,environment:'DEV',now:()=>1000,
      readArmedWindow:async()=>({id:windowId,fixtureId,until:2000}),
      resolveEligibleFixture:async()=>({id:fixtureId,optedIn:true})};
    const make=()=>createStandingFixtureReservation({...options,claim:createPrivateWindowClaim(root)});
    const first=make(),second=make();
    assert.deepEqual((await Promise.all([first({},requestId),second({},secondId)])).sort(),['admitted','already-attempted']);
    assert.equal(await make()({},requestId),'already-attempted');
    assert.deepEqual(readdirSync(root),['window-'+windowId+'.once']);
    assert.equal(readFileSync(join(root,readdirSync(root)[0])).length,0);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('off, expired, long, wrong fixture and absent opt-in never consume an attempt',async()=>{
  const base={enabled:true,environment:'DEV',now:()=>1000,
    readArmedWindow:async()=>({id:windowId,fixtureId,until:2000}),
    resolveEligibleFixture:async()=>({id:fixtureId,optedIn:true}),
    claim:()=>assert.fail('closed reservation reached claim')};
  for(const options of [{enabled:false},{environment:'production'},{readArmedWindow:()=>null},
    {readArmedWindow:()=>({id:windowId,fixtureId,until:1000})},
    {readArmedWindow:()=>({id:windowId,fixtureId,until:301001})},
    {resolveEligibleFixture:()=>({id:secondId,optedIn:true})},{resolveEligibleFixture:()=>({id:fixtureId,optedIn:false})}]){
    assert.equal(await createStandingFixtureReservation({...base,...options})({},requestId),'limited');
  }
  assert.equal(await createStandingFixtureReservation(base)(null,requestId),'login-required');
  assert.equal(await createStandingFixtureReservation(base)({},'invalid'),'limited');
});
test('a claim is unavailable in nonprivate, missing or symlinked directories',()=>{
  const root=mkdtempSync(join(tmpdir(),'ef399-budget-qa.'));
  try{
    mkdirSync(join(root,'public'),{mode:0o755});
    chmodSync(join(root,'public'),0o755);
    symlinkSync(root,join(root,'link'));
    for(const name of ['public','link','missing']) assert.equal(createPrivateWindowClaim(join(root,name))(windowId),'unavailable');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('armed window is strict, operator-owned and never follows a symlink',()=>{
  const root=mkdtempSync(join(tmpdir(),'ef399-arm-qa.'));
  try{
    const path=join(root,'armed'),deadline=1800000000000;
    const body=windowId+' '+fixtureId+' '+deadline+'\n';
    const options={operatorUid:process.getuid()};
    const read=createOperatorWindowReader(path,options);
    assert.equal(read(),null);
    writeFileSync(path,body,{mode:0o600});
    assert.deepEqual(read(),{id:windowId,fixtureId,until:deadline});
    assert.equal(createOperatorWindowReader(path,{operatorUid:options.operatorUid+1})(),null);
    symlinkSync(path,join(root,'link'));
    assert.equal(createOperatorWindowReader(join(root,'link'),options)(),null);
    chmodSync(path,0o622);
    assert.equal(read(),null);
    chmodSync(path,0o600);
    writeFileSync(path,body.replace('1800000000000','180000000000x'));
    assert.equal(read(),null);
    writeFileSync(path,body);
    chmodSync(root,0o722);
    assert.equal(read(),null);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('a cancelled lookup leaves the one-shot window unconsumed',async()=>{
  const controller=new AbortController();
  const reserve=createStandingFixtureReservation({enabled:true,environment:'DEV',now:()=>1000,
    readArmedWindow:()=>({id:windowId,fixtureId,until:2000}),
    resolveEligibleFixture:async()=>{controller.abort();return {id:fixtureId,optedIn:true};},
    claim:()=>assert.fail('abort must not consume a receipt')});
  assert.equal(await reserve({},requestId,controller.signal),'limited');
});
