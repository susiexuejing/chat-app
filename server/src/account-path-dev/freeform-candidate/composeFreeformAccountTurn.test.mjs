import test from 'node:test';
import assert from 'node:assert/strict';
import {composeFreeformAccountTurn as compose} from './composeFreeformAccountTurn.mjs';
const base={environment:'DEV',enabled:true, reserve:async()=> 'admitted',
 sendAdmitted:async()=>({choices:[{finish_reason:'stop',message:{role:'assistant',content:'好。'}}]}),
 readOwnedTurnContext:async()=>({owner:'A',thread:'one',rows:[]}),
 readPreviousOwnedTurn:async()=>null,transaction:async()=>assert.fail('no path requested'),onUsage:()=>{}};
test('closed without any standing-runtime dependency, correct environment or explicit flag',()=>{
 for(const key of ['reserve','sendAdmitted','readOwnedTurnContext','readPreviousOwnedTurn','transaction','onUsage'])
   assert.equal(compose({...base,[key]:undefined}),undefined);
 assert.equal(compose({...base,environment:'production'}),undefined);
 assert.equal(compose({...base,enabled:false}),undefined);
});
test('budget gate denies call before reading transcript or touching network',async()=>{
 const close=compose({...base,reserve:async()=> 'limited',
  readOwnedTurnContext:async()=>assert.fail('history touched'),sendAdmitted:async()=>assert.fail('provider touched')});
 assert.deepEqual(await close({}, {requestId:'00000000-0000-4000-8000-000000000001',text:'今天只想聊聊天',consent:false}),{status:'limited'});
});
test('correctly composed chat without save completes without writing a path',async()=>{
 const send=compose(base);
 assert.equal((await send({}, {requestId:'00000000-0000-4000-8000-000000000001',text:'今天只想聊聊天',consent:false})).reply,'好。');
});
