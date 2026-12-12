import test from 'node:test';
import assert from 'node:assert/strict';
import {patchStandingAccountSource} from './buildStandingDevOverlay.candidate.mjs';
test('ordinary overlay never adds the sender endpoint',()=>{
  const filename='src/quiz-public/unix-http.mjs';
  const stub='const bounded=12288, boundedNext=0;';
  assert.doesNotMatch(patchStandingAccountSource(filename,stub),/chat-path\/rehearse/);
  const withSender=patchStandingAccountSource(filename,stub,{withFixtureSender:true});
  assert.match(withSender,/route\.add\('POST chat-path\/rehearse'\)/);
  assert.doesNotMatch(withSender,/GET chat-path\/rehearse/);
});
