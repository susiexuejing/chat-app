import assert from 'node:assert/strict';
import test from 'node:test';
import {
  body, deferred, harness, MESSAGE, MODE, ORDINARY_START, OWNER, plain,
  providerResponse, REPLY, settle, START, STREAM,
} from './devEphemeralHarness.mjs';

function assertIsolated(h) {
  assert.deepEqual(h.identityCalls(), [], 'no identity content read/write or durable conversation operation');
}
async function start(h, input = body(), options = {}) {
  const run = await h.request('POST', START, { input, ...options });
  await settle();
  return run;
}
async function open(h, sessionId, options = {}) {
  return h.request('GET', STREAM, { query: { sessionId }, ...options });
}

test('shared cookie DEV turn runs real provider path with current input only, no persistent state through completion/close', async () => {
  const h = await harness();
  const initialProfile = plain(h.profile);
  const { res } = await start(h);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.requestMode, MODE);
  assert.equal(res.body.userTurn, 1);
  const session = h.sessions[0];
  assert.equal(session.ownerSessionId, OWNER);
  assert.equal(session.userId, '');
  assert.equal(session.neuralProfile.userId, '');
  assert.equal(session.requestMode, MODE);
  assert.throws(() => { session.requestMode = undefined; }, TypeError);
  assert.equal(Object.getOwnPropertyDescriptor(session, 'requestMode').configurable, false);
  assert.equal(session.flowResult, null);
  assert.equal(session.deepDone, true);
  assert.equal(h.providerRequests.length, 1);
  const request = JSON.parse(h.providerRequests[0].options.body);
  assert.equal(request.stream, true);
  assert.equal(request.model, 'qwen3.6-plus');
  assert.equal(request.messages.length, 2);
  assert.deepEqual(request.messages[1], { role: 'user', content: MESSAGE });
  assert.match(request.messages[0].content, /当前是第 1 轮/);
  assert.match(request.messages[0].content, /当前这条用户消息是关于用户的唯一事实来源/);
  assert.doesNotMatch(JSON.stringify(request), /PRIOR-PRIVATE|shared-anonymous-cookie-owner/);
  assertIsolated(h);
  const stream = await open(h, res.body.sessionId);
  h.tick(3100);
  assert.equal(stream.res.ended, true);
  assert.deepEqual(stream.events().map(x => x.eventType), ['turn.started', 'deep.delta', 'deep.completed', 'turn.completed']);
  assert.equal(stream.events().find(x => x.eventType === 'deep.delta').content, REPLY);
  stream.close(); // Duplicate close must not introduce a late persistence write.
  assertIsolated(h);
  assert.deepEqual(plain(h.profile), initialProfile);
  for (const secret of [OWNER, MESSAGE, REPLY]) assert.ok(!JSON.stringify(h.logs).includes(secret));
  for (const { name, args } of h.calls.filter(x => ['audit', 'diagnostic'].includes(x.name))) {
    assert.ok(!JSON.stringify(args).includes(MESSAGE), `${name} does not acquire raw input`);
    assert.ok(!JSON.stringify(args).includes(OWNER), `${name} does not acquire owner identity`);
  }
});

test('unmarked ordinary chat on the same cookie retains neural, flow, LTU, evolution and close behavior', async () => {
  const h = await harness();
  const { res } = await h.request('POST', ORDINARY_START, { input: {
    roleId: 'clever-fox', message: MESSAGE, conversationId: 'existing-conversation', requestId: 'ordinary-1',
  } });
  await settle();
  assert.equal(res.statusCode, 200);
  assert.equal(Object.hasOwn(res.body, 'requestMode'), false);
  assert.equal(res.body.userTurn, 3);
  for (const name of ['local.reaction', 'local.companion']) {
    const calls = h.calls.filter(call => call.name === name);
    assert.equal(calls.length, 1);
    assert.deepEqual(plain(calls[0].args), ['clever-fox', MESSAGE, {}, 3], 'ordinary generators receive raw input and actual turn');
  }
  const session = h.sessions[0];
  assert.equal(session.userId, OWNER);
  assert.equal(session.neuralProfile, h.profile);
  const sent = JSON.parse(h.providerRequests[0].options.body);
  assert.match(sent.messages[0].content, /PRIOR-PRIVATE-LTU/);
  assert.match(sent.messages[0].content, /PRIOR-PRIVATE-CHANGE-BLOCK/);
  const stream = await open(h, res.body.sessionId);
  h.tick(3100);
  assert.equal(stream.res.ended, true);
  const names = h.identityCalls().map(x => x.name);
  for (const required of [
    'conversation.verifyOwned', 'turn.incrementIdempotent', 'neural.getOrCreateProfile', 'flow.analyzeFlow',
    'change.recordChange', 'change.getChangeBlock', 'change.getChangeTrends', 'ltu.loadProfile',
    'ltu.generateLTUSummary', 'ltu.updateProfile', 'fs.existsSync', 'fs.readFileSync',
    'evolution.adjustWeights', 'evolution.logWeightChange', 'neural.updateAfterSession', 'neural.saveProfiles',
  ]) assert.ok(names.includes(required), `${required} remains on the ordinary path`);
  assert.deepEqual(h.calls.find(x => x.name === 'neural.getOrCreateProfile').args, [OWNER, 'clever-fox']);
});

test('ordinary unmarked first turn still uses real profile and still updates it after completion', async () => {
  const h = await harness();
  const { res } = await h.request('POST', ORDINARY_START, { input: { roleId: 'clever-fox', message: MESSAGE } });
  await settle();
  const stream = await open(h, res.body.sessionId);
  h.tick(3100);
  assert.equal(res.body.userTurn, 1);
  for (const name of ['local.reaction', 'local.companion']) {
    const calls = h.calls.filter(call => call.name === name);
    assert.equal(calls.length, 1);
    assert.deepEqual(plain(calls[0].args), ['clever-fox', MESSAGE, {}, 1], 'ordinary first-turn arguments remain unchanged');
  }
  assert.equal(stream.res.ended, true);
  const names = h.identityCalls().map(x => x.name);
  assert.ok(names.includes('neural.getOrCreateProfile'));
  assert.ok(names.includes('ltu.updateProfile'));
  assert.ok(names.includes('neural.updateAfterSession'));
  assert.ok(!names.includes('turn.incrementIdempotent'));
});

for (const message of ['你好', '你是谁', '你今天在做什么']) test(`DEV greeting uses the isolated primary AI path: ${message}`, async () => {
  const h = await harness();
  const { res } = await start(h, body({ message }));
  assert.equal(res.body.requestMode, MODE);
  assert.equal(h.providerRequests.length, 1);
  assert.equal(res.body.frontFlowText, '');
  assert.equal(res.body.reactionLayer, '');
  assert.equal(res.body.companionLayer, '');
  assert.equal(h.sessions[0].deepReadyAt, h.sessions[0].createdAt);
  const stream = await open(h, res.body.sessionId);
  h.tick(100);
  assert.equal(stream.res.ended, true);
  assert.ok(stream.events().some(x => x.eventType === 'deep.delta'));
  assert.ok(!stream.events().some(x => ['reaction', 'companion'].includes(x.eventType)));
  assertIsolated(h);
});

for (const message of ['你好', '你是谁', '你今天在做什么']) test(`ordinary greeting remains local-only: ${message}`, async () => {
  const h = await harness();
  const { res } = await h.request('POST', ORDINARY_START, { input: { roleId: 'clever-fox', message } });
  await settle();
  assert.equal(h.providerRequests.length, 0);
  assert.match(res.body.frontFlowText, /我是聪明狐狸/);
  const stream = await open(h, res.body.sessionId);
  h.tick(100);
  assert.equal(stream.res.ended, true);
  assert.ok(!stream.events().some(x => x.eventType === 'deep.delta'));
});

test('stop/close during in-flight provider does not write identity state when provider later finishes', async () => {
  const result = deferred();
  const h = await harness({ provider: () => result.promise });
  const { res } = await start(h);
  const stream = await open(h, res.body.sessionId);
  const initialWrites = stream.res.writes.length;
  stream.close();
  assertIsolated(h);
  result.resolve(providerResponse());
  await settle();
  h.tick(3100);
  assert.equal(h.sessions[0].deepDone, false, 'closed DEV work cannot publish late completion');
  assert.equal(h.sessions[0].userMessage, '');
  assert.deepEqual(plain(h.sessions[0].deepChunks), []);
  assert.equal(stream.res.writes.length, initialWrites, 'stopped SSE is not resumed');
  assertIsolated(h);
});

test('close/stop before SSE attachment and later expiry do not create durable identity/history', async () => {
  const h = await harness();
  const { res } = await start(h);
  h.tick(11 * 60 * 1000);
  const expired = await open(h, res.body.sessionId);
  assert.equal(expired.res.statusCode, 404);
  assertIsolated(h);
});

for (const [name, options] of [
  ['missing API key', { apiKey: '' }],
  ['provider HTTP failure', { provider: async () => providerResponse({ status: 503 }) }],
  ['provider network failure', { provider: async () => { throw new Error('mock network failure'); } }],
  ['missing response reader', { provider: async () => providerResponse({ noReader: true }) }],
  ['reader failure', { provider: async () => providerResponse({ readError: true }) }],
  ['empty output', { provider: async () => providerResponse({ text: '' }) }],
  ['reasoning fallback', { provider: async () => providerResponse({ reasoning: true }) }],
]) test(`${name} is isolated on completion/close`, async () => {
  const h = await harness(options);
  const { res } = await start(h);
  assert.equal(res.body.requestMode, MODE);
  const stream = await open(h, res.body.sessionId);
  h.tick(3100);
  assert.equal(stream.res.ended, true);
  assertIsolated(h);
});

test('SSE timeout followed by late provider response remains isolated', async () => {
  const result = deferred();
  const h = await harness({ provider: () => result.promise });
  const { res } = await start(h);
  const stream = await open(h, res.body.sessionId);
  h.tick(150001);
  assert.equal(stream.res.ended, true);
  assert.equal(stream.events().at(-1).eventType, 'error');
  result.resolve(providerResponse());
  await settle();
  assertIsolated(h);
});

test('authentication and CSRF remain required before mode can start', async () => {
  for (const options of [{ owner: null }, { csrf: '' }]) {
    const h = await harness();
    const { res } = await start(h, body(), options);
    assert.equal(res.statusCode, options.owner === null ? 401 : 403);
    assert.equal(h.providerRequests.length, 0);
    assert.equal(h.sessions.length, 0);
    assert.deepEqual(plain(h.calls.find(x => x.name === 'auth').args[1]), { requireCsrf: true });
    assertIsolated(h);
  }
});

test('SSE ownership is still the authenticated cookie owner, never supplied userId', async () => {
  const h = await harness();
  const { res } = await start(h);
  const other = await open(h, res.body.sessionId, { owner: 'different-owner' });
  assert.equal(other.res.statusCode, 404);
  assert.equal(other.res.writes.length, 0);
  const missing = await open(h, res.body.sessionId, { owner: null });
  assert.equal(missing.res.statusCode, 401);
  assertIsolated(h);
});

for (const nodeEnv of ['production', 'test', '', undefined]) test(`dedicated route absent outside explicit development (${String(nodeEnv)})`, async () => {
  const h = await harness({ nodeEnv });
  const { res } = await start(h);
  assert.equal(res.statusCode, 404);
  assert.equal(h.providerRequests.length, 0);
  assert.equal(h.sessions.length, 0);
  assertIsolated(h);
});

test('runtime environment recheck fails closed even if handler was registered earlier', async () => {
  const h = await harness();
  h.process.env.NODE_ENV = 'production';
  const { res } = await start(h);
  assert.equal(res.statusCode, 404);
  assert.equal(h.providerRequests.length, 0);
  assertIsolated(h);
});

for (const [name, input] of [
  ['missing body', undefined], ['null body', null], ['array body', []],
  ['missing mode', { roleId: 'clever-fox', message: MESSAGE, requestId: 'request-1' }],
  ['wrong mode', body({ requestMode: 'dev-ephemeral-v2' })], ['null mode', body({ requestMode: null })],
  ['wrong role', body({ roleId: 'warm-bear' })], ['object role', body({ roleId: {} })],
  ['missing message', body({ message: undefined })], ['object message', body({ message: {} })],
  ['empty message', body({ message: '' })], ['blank message', body({ message: ' \n\t' })],
  ['oversize message', body({ message: 'a'.repeat(1001) })], ['missing requestId', body({ requestId: undefined })],
  ['empty requestId', body({ requestId: '' })], ['unsafe requestId', body({ requestId: '../x' })],
  ['object requestId', body({ requestId: {} })], ['oversize requestId', body({ requestId: 'x'.repeat(101) })],
  ['conversationId', body({ conversationId: 'real-conversation' })], ['null conversationId', body({ conversationId: null })],
  ['empty conversationId', body({ conversationId: '' })], ['undefined conversationId', body({ conversationId: undefined })],
  ['userId', body({ userId: OWNER })], ['history', body({ history: ['private'] })],
  ['provider override', body({ model: 'other' })], ['turn override', body({ userTurn: 99 })],
]) test(`invalid DEV input rejects ${name} before provider or identity access`, async () => {
  const h = await harness();
  const { res } = await h.request('POST', START, { input });
  await settle();
  assert.equal(res.statusCode, 400);
  assert.equal(h.providerRequests.length, 0);
  assert.equal(h.sessions.length, 0);
  assertIsolated(h);
});

test('boundary lengths and safe request ID are accepted', async () => {
  const h = await harness();
  const { res } = await start(h, body({ message: 'a'.repeat(1000), requestId: '100000_A_z-0'.padEnd(100, 'x') }));
  assert.equal(res.statusCode, 200);
  assert.equal(h.providerRequests.length, 1);
  assertIsolated(h);
});

test('all markers reject on ordinary route, so no silent mode downgrade on new backend', async () => {
  const h = await harness();
  for (const requestMode of [MODE, 'unknown', null, false, undefined]) {
    const { res } = await h.request('POST', ORDINARY_START, { input: body({ requestMode }) });
    assert.equal(res.statusCode, 400);
  }
  assert.equal(h.providerRequests.length, 0);
  assert.equal(h.sessions.length, 0);
  assertIsolated(h);
});

test('separate ephemeral starts cannot acquire history or share mutable neutral profile arrays', async () => {
  const h = await harness();
  await start(h);
  const first = h.sessions[0];
  first.neuralProfile.influenceLog.push('PRIOR-PRIVATE-MUTATION');
  first.neuralProfile.subconscious.recentTopics.push('PRIOR-PRIVATE-TOPIC');
  await start(h, body({ requestId: '100000_request_2', message: '现在我只想谈另一件当前的事情。' }));
  const second = h.sessions[1];
  assert.notEqual(first.sessionId, second.sessionId);
  assert.notEqual(first.neuralProfile, second.neuralProfile);
  assert.deepEqual(plain(second.neuralProfile.influenceLog), []);
  assert.deepEqual(plain(second.neuralProfile.subconscious.recentTopics), []);
  assert.equal(second.neuralProfile.subconscious.totalInteractions, 0);
  assert.doesNotMatch(h.providerRequests[1].options.body, /PRIOR-PRIVATE|今天的测试/);
  assertIsolated(h);
});

test('direct provider invocation cannot force DEV into historical turn/prompt path', async () => {
  const h = await harness();
  await start(h);
  await h.startDeepAnalysis(h.sessions[0], 99);
  assert.equal(h.providerRequests.length, 2);
  const promptCalls = h.calls.filter(x => x.name === 'prompt');
  assert.deepEqual(promptCalls.map(x => x.args[8]), [1, 1]);
  assert.ok(h.calls.filter(x => x.name === 'validator').every(x => x.args[0].userTurn === 1));
  assertIsolated(h);
});

// EF-385 terminal transport regressions (synthetic provider, actual handlers).
{
const frame = text => ({ done: false, value: new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`) });
function provider({ partial = true, terminal = 'reject', cancel = 'resolve' } = {}) {
  const pending = deferred();
  let reads = 0, cancels = 0;
  return { pending, get reads() { return reads; }, get cancels() { return cancels; }, response: {
    status: 200, ok: true, body: { getReader: () => ({
      read: async () => {
        reads++;
        if (partial && reads === 1) return frame(REPLY);
        if (terminal === 'reject') throw new Error('PRIVATE-PROVIDER-ERROR');
        if (terminal === 'done') return { done: true };
        return pending.promise;
      },
      cancel: () => {
        cancels++;
        if (cancel === 'throw') throw new Error('PRIVATE-CANCEL-ERROR');
        if (cancel === 'reject') return Promise.reject(new Error('PRIVATE-CANCEL-ERROR'));
        if (cancel === 'hang') return new Promise(() => {});
        return Promise.resolve();
      },
    }) },
  } };
}
async function run(p, ordinary = false) {
  const h = await harness({ provider: async () => p.response });
  const start = await h.request('POST', ordinary ? ORDINARY_START : START, { input: ordinary
    ? { roleId: 'clever-fox', message: MESSAGE, conversationId: 'existing', requestId: 'ordinary' } : body() });
  await settle();
  const stream = await h.request('GET', STREAM, { query: { sessionId: start.res.body.sessionId } });
  return { h, stream, session: h.sessions[0] };
}
function assertFailed({ h, stream, session }, ordinary = false) {
  assert.equal(session.deepDone, false);
  assert.equal(session.deepStreaming, false);
  assert.equal(session.deepError, 'deep_analysis_failure');
  assert.deepEqual(plain(session.deepChunks), []);
  assert.equal(stream.res.ended, true);
  const events = stream.events();
  if (!ordinary && stream.res.statusCode === 404) {
    assert.deepEqual(events, [], 'failed DEV session already revoked before SSE attachment');
    assert.equal(session.userMessage, '');
  } else {
    assert.deepEqual(events.filter(x => ['error', 'deep.delta', 'deep.completed', 'turn.completed'].includes(x.eventType)).map(x => x.eventType), ['error']);
    assert.equal(events.find(x => x.eventType === 'error').code, 'deep_response_failed');
  }
  assert.ok(!h.calls.some(x => x.name === 'validator'));
  assert.ok(!h.calls.some(x => ['ltu.updateProfile', 'evolution.adjustWeights', 'evolution.logWeightChange', 'neural.updateAfterSession', 'neural.saveProfiles'].includes(x.name)));
  assert.ok(!h.calls.some(x => x.name === 'audit' && x.args[0].providerCategory === 'stream_completed'));
  assert.equal(h.providerRequests.length, 1, 'no automatic retry');
  assert.doesNotMatch(JSON.stringify([h.logs, events]), /PRIVATE-/);
  if (!ordinary) assert.deepEqual(h.identityCalls(), []);
}
for (const ordinary of [false, true]) for (const partial of [false, true]) {
  test(`${ordinary ? 'ordinary' : 'DEV'} ${partial ? 'partial' : 'empty'} read failure never succeeds or saves failed output`, async () => {
    const p = provider({ partial });
    const r = await run(p, ordinary);
    r.h.tick(3100); await settle();
    r.stream.close();
    assertFailed(r, ordinary);
    assert.equal(p.cancels, 1);
  });
}
for (const ordinary of [false, true]) for (const partial of [false, true]) for (const late of ['resolve', 'reject']) {
  test(`${ordinary ? 'ordinary' : 'DEV'} ${partial ? 'partial' : 'empty'} timeout ignores late ${late} even when cancel hangs`, async () => {
    const p = provider({ partial, terminal: 'pending', cancel: 'hang' });
    const r = await run(p, ordinary);
    r.h.tick(ordinary ? 60000 : 120000); await settle(); r.h.tick(100); await settle();
    assertFailed(r, ordinary);
    const before = JSON.stringify([r.session.deepChunks, r.h.calls, r.stream.res.writes]);
    const reads = p.reads;
    if (late === 'resolve') p.pending.resolve(frame('这个超时之后的内容必须被忽略。'));
    else p.pending.reject(new Error('PRIVATE-LATE-ERROR'));
    await settle(); r.h.tick(1000);
    assert.equal(JSON.stringify([r.session.deepChunks, r.h.calls, r.stream.res.writes]), before);
    assert.equal(p.reads, reads);
    assert.equal(p.cancels, 1);
  });
}
for (const cancel of ['throw', 'reject']) {
  test(`cancel ${cancel} does not replace safe failure or cause an unhandled rejection`, async () => {
    const r = await run(provider({ cancel }));
    r.h.tick(3100); await settle();
    assertFailed(r);
  });
}
test('clean completion retains success and clears its timeout', async () => {
  const p = provider({ terminal: 'done' });
  const { h, stream, session } = await run(p);
  h.tick(3100); await settle();
  assert.equal(session.deepDone, true);
  assert.equal(session.deepError, null);
  assert.equal(p.cancels, 0);
  assert.deepEqual(stream.events().slice(-3).map(x => x.eventType), ['deep.delta', 'deep.completed', 'turn.completed']);
  assert.deepEqual(plain(session.deepChunks), [], 'successful raw pair is retained only in bounded conversation context');
  assert.equal(session.userMessage, '');
  const before = JSON.stringify([h.calls, stream.res.writes]);
  h.tick(60000); await settle();
  assert.equal(JSON.stringify([h.calls, stream.res.writes]), before);
  assert.deepEqual(h.identityCalls(), []);
});

}

// Cross-handler coverage runs in the dedicated Node 24 server VM CI step.
import './streamTerminalIntegration.mjs';

// Status-only diagnostics use the real classifier; provider and audit I/O stay synthetic.
{
const cases = [
  [400, 'response_http_400'], [401, 'response_http_401'], [403, 'response_http_403'],
  [404, 'response_http_404'], [429, 'response_http_429'], [402, 'response_http_other_4xx'],
  [418, 'response_http_other_4xx'], [499, 'response_http_other_4xx'],
];
const providerCategories = h => h.calls.filter(x => x.name === 'audit').map(x => x.args[0].providerCategory).filter(Boolean);
const details = h => providerCategories(h).filter(x => x.startsWith('response_http_'));
async function begin(h, ordinary) {
  const result = await h.request('POST', ordinary ? ORDINARY_START : START, { input: ordinary
    ? { roleId: 'clever-fox', message: MESSAGE, conversationId: 'existing', requestId: 'ordinary-http' } : body() });
  await settle();
  return result;
}
for (const ordinary of [false, true]) for (const [status, category] of cases) {
  test(`${ordinary ? 'ordinary' : 'DEV'} HTTP ${status} adds exactly one private detail before handling the failure`, async () => {
    let reads = 0, h;
    h = await harness({ provider: async () => ({ ...providerResponse({ status }), text: async () => {
      reads++;
      assert.deepEqual(details(h), [category]);
      assert.deepEqual(providerCategories(h).slice(-2), ['response_client_error', category]);
      return 'PRIVATE-RAW-CODE PRIVATE-RAW-MESSAGE PRIVATE-RAW-BODY https://private.invalid PRIVATE-MODEL PRIVATE-KEY';
    } }) });
    const initial = await begin(h, ordinary);
    assert.equal(initial.res.statusCode, 200);
    assert.equal(reads, ordinary ? 1 : 0, 'only ordinary chat retains the discarded error body read');
    assert.equal(h.sessions[0].deepError, 'provider_api_error');
    assert.equal(h.sessions[0].deepDone, false);
    const stream = await open(h, initial.res.body.sessionId);
    h.tick(3100); await settle();
    assert.equal(stream.res.ended, true);
    if (ordinary) {
      assert.deepEqual(stream.events().filter(x => ['error', 'deep.delta', 'deep.completed', 'turn.completed'].includes(x.eventType)).map(x => x.eventType), ['error']);
      assert.equal(stream.events().at(-1).code, 'deep_response_failed');
    } else {
      assert.equal(stream.res.statusCode, 404, 'DEV failure revokes before stream attachment');
      assert.deepEqual(stream.events(), []);
      assert.equal(h.sessions[0].userMessage, '');
    }
    assert.deepEqual(details(h), [category]);
    assert.equal(providerCategories(h).filter(x => x === 'response_client_error').length, 1);
    assert.equal(h.calls.filter(x => x.name === 'diagnostic' && x.args[1] === 'provider_failed').length, 1);
    assert.equal(h.providerRequests.length, 1, 'no retry');
    assert.ok(!h.calls.some(x => ['ltu.updateProfile', 'evolution.adjustWeights', 'neural.updateAfterSession', 'neural.saveProfiles'].includes(x.name)));
    if (!ordinary) assertIsolated(h);
    else assert.ok(h.calls.some(x => x.name === 'change.recordChange'), 'ordinary start-stage input processing remains');
    assert.doesNotMatch(JSON.stringify([h.logs, initial.res.body, stream.events(), h.calls.filter(x => x.name === 'diagnostic')]), /PRIVATE-RAW|private\.invalid|PRIVATE-MODEL|PRIVATE-KEY|response_http_/);
    const detailedEvents = h.calls.filter(x => x.name === 'audit' && x.args[0].providerCategory === category);
    assert.deepEqual(Object.keys(detailedEvents[0].args[0]).sort(), ['ef45ProbeMarker', 'providerCategory']);
  });
}
for (const ordinary of [false, true]) for (const behavior of ['reject', 'hang']) test(`${ordinary ? 'ordinary' : 'DEV'} HTTP failure with error body ${behavior}`, async () => {
  const pending = deferred();
  let reads = 0;
  const h = await harness({ provider: async () => ({ ...providerResponse({ status: 401 }), text: () => {
    reads++;
    return behavior === 'reject' ? Promise.reject(new Error('PRIVATE-BODY-FAILURE')) : pending.promise;
  } }) });
  const initial = await begin(h, ordinary);
  assert.equal(reads, ordinary ? 1 : 0);
  assert.deepEqual(providerCategories(h).slice(0, 4), ['request_reached', 'request_started', 'response_client_error', 'response_http_401']);
  assert.deepEqual(details(h), ['response_http_401']);
  if (ordinary && behavior === 'hang') {
    assert.equal(h.sessions[0].deepError, null, 'ordinary body wait remains unchanged');
    pending.resolve('PRIVATE-BODY-CONTENT'); await settle();
  } else assert.equal(h.sessions[0].deepError, 'provider_api_error');
  const stream = await open(h, initial.res.body.sessionId);
  h.tick(3100); await settle();
  assert.equal(h.sessions[0].deepError, 'provider_api_error');
  assert.deepEqual(details(h), ['response_http_401']);
  assert.equal(reads, ordinary ? 1 : 0);
  assert.equal(h.providerRequests.length, 1);
  assert.doesNotMatch(JSON.stringify([h.logs, stream.events(), h.calls.filter(x => ['audit', 'diagnostic'].includes(x.name))]), /PRIVATE-BODY/);
});
for (const nodeEnv of ['production', 'test', '', undefined]) test(`no new private detail outside explicit DEV (${String(nodeEnv)})`, async () => {
  const h = await harness({ nodeEnv, provider: async () => providerResponse({ status: 401 }) });
  await begin(h, true);
  assert.deepEqual(details(h), []);
  assert.equal(providerCategories(h).filter(x => x === 'response_client_error').length, 1);
  assert.equal(h.sessions[0].deepError, 'provider_api_error');
  assert.equal(h.providerRequests.length, 1);
});
for (const status of [200, 302, 399, 500, 503]) test(`HTTP ${status} does not acquire a private 4xx detail`, async () => {
  const h = await harness({ provider: async () => providerResponse({ status }) });
  await begin(h, false);
  assert.deepEqual(details(h), []);
  assert.equal(h.providerRequests.length, 1);
  assert.equal(h.sessions[0].deepDone, status === 200);
  assert.equal(h.sessions[0].deepError, status === 200 ? null : 'provider_api_error');
});
test('provider rejection before an HTTP response adds no status detail', async () => {
  const h = await harness({ provider: async () => { throw new Error('PRIVATE-FETCH-FAILURE'); } });
  await begin(h, false);
  assert.deepEqual(details(h), []);
  assert.equal(h.providerRequests.length, 1);
  assert.equal(h.sessions[0].deepError, 'deep_analysis_failure');
  assert.doesNotMatch(JSON.stringify(h.logs), /PRIVATE-FETCH/);
});
}

// Same-session lifecycle and bounded context are part of this existing CI suite.
import './devSessionContext.test.mjs';

// Cross-layer pending-admission cancellation regression, on the same CI entrypoint.
import './devPendingCancellation.test.mjs';

// DEV shared visible-budget alignment uses the same existing CI entrypoint.
import './devDeepBudget.test.mjs';

// DEV-only declarative prompt, through the actual prompt and provider request.
import './devDeclarativePrompt.test.mjs';

// Preserve normal output parity and retirement guards after the temporary diagnostic.
import './ef385ValidatorParity.test.mjs';
import './ef385DeepOutputRegression.test.mjs';

// Absolute DEV transport/acceptance deadline and nonblocking failure cleanup.
import './devDeepDeadline.test.mjs';

// DEV primary answer completeness, safety and supported latency option.
import './devPrimaryReply.test.mjs';

// DEV grounded-understanding task and correction-aware provider context contract.
import './devGroundedUnderstandingPrompt.test.mjs';

// DEV explicit access denials must not be mistaken for remembered history.
import './devHistoryAccessDenial.test.mjs';

// Explicitly negotiated DEV practice candidates, through the same provider/SSE path.
import './devPracticeCandidate.test.mjs';

// Manual retry: bounded owner-scoped recovery and actual validated SSE contract.
import './devManualRetryStore.test.mjs';
import './devManualRetry.test.mjs';
import './devManualRetryReview.test.mjs';
import './devManualRetryIntegration.test.mjs';

// Exact current-message history attribution, without semantic paraphrase exemptions.
import './devCurrentHistoryQuotation.test.mjs';


// Opt-in diagnostics remain default-off and cannot alter safety/owner gates.
import './candidate-diagnostic-review.test.mjs';

// Persona identity disclosure, offline only; no changes to DEV provider behavior.
import './personaDisclosure.test.mjs';

// Rejected fallback equality must never preserve a practice candidate.
import './rejectionProvenance.test.mjs';

test('browser live-response QA only admits the armed DEV fixture once and requires normal auth', async () => {
  const now = 1796997600000;
  const message = '开完会，最后那句话没人接。我还在想是不是我说错了。';
  const qa = (seq, extra={}) => body({ requestId: `${now}_qa_${seq}`, message, liveResponseQa:true, ...extra });
  for (const until of [undefined, String(now), String(now+300001), 'unconfigured']) {
    const blocked=await harness({ now, liveQaUntil: until, sharedQaBudget:true });
    assert.equal((await start(blocked, qa(1))).res.statusCode,404);
    assert.equal(blocked.providerRequests.length,0);
    assert.equal(blocked.calls.filter(x=>x.name==='qa.reserve').length,0);
  }
  const noBudget=await harness({ now, liveQaUntil:String(now+60_000) });
  assert.equal((await start(noBudget,qa(10))).res.statusCode,404);
  assert.equal(noBudget.providerRequests.length,0);
  assert.equal(noBudget.calls.filter(x=>x.name==='qa.reserve').length,0);
  const denied=await harness({ now, liveQaUntil:String(now+60_000), sharedQaBudget:'deny' });
  assert.equal((await start(denied,qa(11))).res.statusCode,429);
  assert.equal(denied.providerRequests.length,0);
  assert.equal(denied.calls.filter(x=>x.name==='qa.budget.reserve').length,1);
  const h=await harness({ now, liveQaUntil:String(now+60_000), sharedQaBudget:true });
  const unauthenticated=await start(h,qa(1),{csrf:'wrong'});
  assert.ok([401,403].includes(unauthenticated.res.statusCode));
  assert.equal((await start(h,qa(2,{message:'自由文本不应被这个入口发送'}))).res.statusCode,404);
  assert.equal((await start(h,qa(3,{devConversationId:'demo',afterRequestId:'prior'}))).res.statusCode,400);
  const plainQa={...qa(4)};
  delete plainQa.requestMode;
  assert.equal((await h.request('POST',ORDINARY_START,{input:plainQa})).res.statusCode,400);
  assert.equal(h.providerRequests.length,0);
  assert.equal(h.calls.filter(x=>x.name==='qa.reserve').length,0);
  assert.equal((await start(h,qa(5))).res.statusCode,200);
  assert.equal((await start(h,qa(6))).res.statusCode,404);
  assert.equal(h.calls.filter(x=>x.name==='qa.reserve').length,2);
  assert.equal(h.calls.filter(x=>x.name==='qa.budget.reserve').length,1);
  assert.equal(h.providerRequests.length,1);
  assertIsolated(h);
});

test('DEV free-form respects a colloquial stop in ordinary language and does not save the suppressed question', async () => {
  for (const message of ['算了，我就说到这儿。', '先到这儿吧，我想安静会儿。']) {
    const raw = '要不要说说你刚才为什么犹豫？';
    const h = await harness({ now: 1796997600000, sharedQaBudget: true, provider: async () => providerResponse({ text: raw }) });
    const first = await start(h, body({ requestId: h.now() + '_colloquial_stop', message, devFreeformQa: true }));
    assert.equal(first.res.statusCode, 200);
    const stream = await open(h, first.res.body.sessionId);
    h.tick(3100);
    await settle();
    assert.equal(stream.events().filter(e => e.eventType === 'deep.delta').map(e => e.content).join(''), '好。');
    assert.equal(stream.events().at(-1)?.eventType, 'turn.completed');
    const next = await start(h, body({ requestId: h.now() + '_colloquial_next', message: '换个话题，门口那个纸箱是邻居的。',
      devFreeformQa: true, devConversationId: first.res.body.devConversationId, afterRequestId: first.req.body.requestId }));
    assert.equal(next.res.statusCode, 200);
    const sent = JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
    assert.equal(sent.find(m => m.role === 'assistant').content, '好。');
    assert.equal(sent.some(m => m.content.includes(raw)), false);
    assertIsolated(h);
  }
});
test('DEV free-form does not send or retain an unsupported promise about an unavailable original', async () => {
  const message = '只有带日期那张可以。找不到就告诉我，别发别的。';
  const safe = '我这里没法查找那份原件，也不会拿别的代替。';
  for (const raw of [
    '明白，只找带日期的那张。若找不到我会直接告知，绝不发其他图片。',
    '若找不到带日期的那张，我会直接告诉你，绝不发其他票。'
  ]) {
    const h = await harness({ now: 1796997600000, sharedQaBudget: true, provider: async () => providerResponse({ text: raw }) });
    const first = await start(h, body({ requestId: h.now() + '_source_only', message, devFreeformQa: true }));
    assert.equal(first.res.statusCode, 200);
    const stream = await open(h, first.res.body.sessionId);
    h.tick(3100);
    await settle();
    assert.equal(stream.events().filter(e => e.eventType === 'deep.delta').map(e => e.content).join(''), safe);
    assert.equal(stream.events().at(-1)?.eventType, 'turn.completed');
    const next = await start(h, body({ requestId: h.now() + '_source_next', message: '那先不发了。我刚发现原文件还在手机上。', devFreeformQa: true, devConversationId: first.res.body.devConversationId, afterRequestId: first.req.body.requestId }));
    assert.equal(next.res.statusCode, 200);
    const sent = JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
    assert.equal(sent.find(m => m.role === 'assistant').content, safe);
    assert.equal(sent.some(m => m.content.includes(raw)), false);
    assertIsolated(h);
  }
});

test('completed DEV reminder labels and enclosing quotes display and persist verbatim', async () => {
  const message = '给我一句照片备份的提醒文字。';
  for (const raw of ['提醒：今晚记得备份照片。', '“今晚记得备份照片。”', '「今晚记得备份照片。」']) {
    const h = await harness({ now: 1796997600000, sharedQaBudget: true, provider: async () => providerResponse({ text: raw }) });
    const first = await start(h, body({ requestId: h.now() + '_short_reminder', message, devFreeformQa: true }));
    assert.equal(first.res.statusCode, 200);
    const stream = await open(h, first.res.body.sessionId);
    h.tick(3100);
    await settle();
    assert.equal(stream.events().filter(e => e.eventType === 'deep.delta').map(e => e.content).join(''), raw);
    assert.equal(stream.events().at(-1)?.eventType, 'turn.completed');
    const next = await start(h, body({ requestId: h.now() + '_reminder_next', message: '对，今晚就备份。', devFreeformQa: true, devConversationId: first.res.body.devConversationId, afterRequestId: first.req.body.requestId }));
    assert.equal(next.res.statusCode, 200);
    const sent = JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
    assert.equal(sent.find(m => m.role === 'assistant').content, raw);
    assertIsolated(h);
  }
});

test('DEV short reply exception does not expose a reasoning prefix or incomplete stream', async () => {
  const message = '给我一句照片备份的提醒文字。';
  for (const options of [
    {text:'“分析今晚记得备份照片。”'},
    {text:'提醒：推理应该如何回复。'},
    {text:'“今晚记得备份照片。'},
    {text:'“今晚记得备份照片。”', readError: true},
    {text:'“今晚记得备份照片。”', reasoning: true},
  ]) {
    const h = await harness({now: 1796997600000, sharedQaBudget: true, provider: async () => providerResponse(options)});
    const first = await start(h, body({requestId: h.now() + '_short_block', message, devFreeformQa: true}));
    assert.equal(first.res.statusCode, 200);
    const stream = await open(h, first.res.body.sessionId);
    h.tick(3100);
    await settle();
    assert.equal(stream.events().some(e => e.eventType === 'deep.delta' && e.content.includes(options.text)), false, options.text);
    assertIsolated(h);
  }
});

test('DEV reply preserves the user\'s uncertainty about an unverified photo location', async () => {
  const raw = '原图在另一台设备上，所以这张照片里看不到票面日期。';
  const message = '我刚翻到一张旧车票的照片，票面日期被裁掉了，原图好像在另一台设备上。';
  const h = await harness({now:1796997600000, sharedQaBudget:true, provider:async()=>providerResponse({text:raw})});
  const first = await start(h, body({requestId:h.now()+'_uncertain_location', message, devFreeformQa:true}));
  assert.equal(first.res.statusCode,200);
  const stream = await open(h,first.res.body.sessionId);
  h.tick(3100);
  await settle();
  const displayed = stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
  assert.equal(stream.events().at(-1)?.eventType,'turn.completed');
  assert.ok(displayed.trim(),'provide a natural visible reply rather than dropping the turn');
  const next = await start(h,body({requestId:h.now()+'_uncertain_next', message:'哦，想起来了，也可能在电脑里。',devFreeformQa:true,devConversationId:first.res.body.devConversationId,afterRequestId:first.req.body.requestId}));
  assert.equal(next.res.statusCode,200);
  const sent = JSON.parse(h.providerRequests.at(-1).options.body).messages.slice(1);
  assert.equal(sent.find(m=>m.role==='assistant').content,displayed);
  assertIsolated(h);
  assert.doesNotMatch(displayed,/原图在另一台设备上[，。]|所以这张照片里看不到票面日期/u);
  if (displayed.includes('另一台设备')) assert.match(displayed,/好像|可能|也许|不一定|还不确定/u);
});

test('DEV does not hedge a confirmed location, erase uncertainty or rewrite quoted copy', async () => {
  for (const [message, raw, expected = raw] of [["原图好像在旧手机里。","原图可能在旧手机里，还没确认。"],["原图确实在另一台设备上。","原图在另一台设备上。"],["原图好像在另一台设备上。刚查过，原图确实在另一台设备上。","原图在另一台设备上。"],["请按原话复述这句：「原图好像在另一台设备上」。","原图好像在另一台设备上。"],["原图好像在另一台设备上。哦对，我刚想起来，是在旧电脑里。","原图在旧电脑里。"],["票面日期裁掉了，原图好像在另一台设备上。","原图在另一台设备上，所以这张照片里看不到票面日期。等你找到再说。","原图可能在另一台设备上，还没确认。等你找到再说。"]]) {
    const h = await harness({now:1796997600000, sharedQaBudget:true, provider:async()=>providerResponse({text:raw})});
    const first=await start(h,body({requestId:h.now()+'_confirmed_or_quoted',message,devFreeformQa:true}));
    assert.equal(first.res.statusCode,200);
    const stream=await open(h,first.res.body.sessionId);
    h.tick(3100);
    await settle();
    assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),expected);
    assert.equal(stream.events().at(-1)?.eventType,'turn.completed');
    assertIsolated(h);
  }
});

for (const [index, [request, expected]] of [["给我一句照片备份的提醒文字。","提醒：「今晚记得备份照片。」"],["照片我今晚得备份，你给我写一句就行。","提醒：今晚记得备份照片。"]].entries()) {
  test('DEV natural topic switch delivers the complete reminder format ' + (index+1), async () => {
    const exchanges = [
      ['我刚翻到一张旧车票的照片，票面日期被裁掉了，原图好像在另一台设备上。','原图在另一台设备上，所以这张照片里看不到票面日期。'],
      ['只有带日期那张可以。找不到就告诉我，别发别的。','明白，只找带日期的那张。若找不到我会直接告知，绝不发其他图片。'],
      ['行，那先不发。对了，'+request,expected],
    ];
    let cursor=0, devConversationId, afterRequestId;
    const h=await harness({now:1796997600000,sharedQaBudget:true,provider:async()=>providerResponse({text:exchanges[cursor++]?.[1] ?? '好。'})});
    let result;
    for (const [i,[message]] of exchanges.entries()) {
      result=await start(h,body({requestId:h.now()+'_reminder_topic_'+i,message,devFreeformQa:true,...(i?{devConversationId,afterRequestId}:{})}));
      assert.equal(result.res.statusCode,200);
      const stream=await open(h,result.res.body.sessionId);
      h.tick(3100);
      await settle();
      const reply = stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
      assert.equal(stream.events().at(-1)?.eventType,'turn.completed');
      if (i===2) assert.equal(reply,expected);
      else assert.ok(reply.trim());
      devConversationId=result.res.body.devConversationId;
      afterRequestId=result.req.body.requestId;
    }
    await start(h,body({requestId:h.now()+'_reminder_topic_check',message:'行，这一句就够了。',devFreeformQa:true,devConversationId,afterRequestId}));
    const messages=JSON.parse(h.providerRequests.at(-1).options.body).messages;
    assert.equal(messages.filter(x=>x.role==='assistant').at(-1)?.content,expected);
    assertIsolated(h);
  });
}

test('DEV reminder formatting does not reinterpret casual or explicitly non-reminder requests',async()=>{
 for(const [message,raw,visible] of [["照片我今晚得备份。","提醒：「今晚记得备份照片。」",false],["给我写一句就行。","提醒：今晚记得备份照片。",false],["我今晚得备份照片，帮我写一句，不用写成提醒。","提醒：今晚记得备份照片。",false],["照片我今晚得备份，你给我写一句就行。","提醒：「草稿分析晚上备份。」",false],["照片我今晚得备份，你给我写一句就行。","提醒：「今晚记得备份照片。",false],["照片我今晚得备份，你给我写一句就行。","记得备份照片。",true],["今天我就是有点累，想随便说说。","嗯，今天挺累。",true]]){
  const h=await harness({now:1796997600000,sharedQaBudget:true,provider:async()=>providerResponse({text:raw})});
  const run=await start(h,body({requestId:h.now()+'_short_reminder_control',message,devFreeformQa:true}));
  assert.equal(run.res.statusCode,200);
  const stream=await open(h,run.res.body.sessionId);
  h.tick(3100);
  await settle();
  assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),visible?raw:'',message);
  assertIsolated(h);
 }
});

for (const raw of ['我无法访问你的设备或历史文件，确实找不到那张原图。','我查过了，没找到带日期的原图。','我无法查看设备，所以没法确认原图在哪。']) {
  test('DEV distinguishes unavailable access from claims about an actual search: '+raw,async()=>{
    const message='只要原来带日期那张。你这边找不到就直接说，别拿裁过的那张替代。';
    const h=await harness({now:1796997600000,sharedQaBudget:true,provider:async()=>providerResponse({text:raw})});
    const first=await start(h,body({requestId:h.now()+'_source_access',message,devFreeformQa:true}));
    assert.equal(first.res.statusCode,200);
    const stream=await open(h,first.res.body.sessionId);
    h.tick(3100);
    await settle();
    const visible=stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join('');
    const next=await start(h,body({requestId:h.now()+'_source_follow',message:'那先不发了。',devFreeformQa:true,devConversationId:first.res.body.devConversationId,afterRequestId:first.req.body.requestId}));
    assert.equal(next.res.statusCode,200);
    const assistant=JSON.parse(h.providerRequests.at(-1).options.body).messages.filter(m=>m.role==='assistant').at(-1)?.content;
    assert.equal(assistant,visible);
    assertIsolated(h);
    if(raw.includes('没法确认'))assert.equal(visible,raw);
    else{
      assert.doesNotMatch(visible,/我查过|确实找不到|没找到带日期/u);
      assert.match(visible,/无法|没法|不能/u);
    }
  });
}

test('DEV leaves the user’s own search and clearly quoted text alone',async()=>{
 const rows=[
 ['我查过旧手机了，没找到带日期的原图。','你查过旧手机，那里面没找到。'],
 ['我刚刚说的是“我查过了，没找到带日期的原图”。你可以原话复述。','你说“我查过了，没找到带日期的原图”。'],
 ['帮我拟一句：原图找不到，就先不发。','原图没找到，那就先不发。'],
 ['我刚才在超市找不到葱。','你找不到葱。']
 ];
 for(const [message,raw] of rows){
  const h=await harness({now:1796997600000,sharedQaBudget:true,provider:async()=>providerResponse({text:raw})});
  const first=await start(h,body({requestId:h.now()+'_user_search',message,devFreeformQa:true}));
  assert.equal(first.res.statusCode,200);
  const stream=await open(h,first.res.body.sessionId);
  h.tick(3100);
  await settle();
  assert.equal(stream.events().filter(e=>e.eventType==='deep.delta').map(e=>e.content).join(''),raw);
  assertIsolated(h);
 }
});

import './ef399-three-turn-evidence-1218.test.mjs';
import './ef399-scoped-web-evidence.test.mjs';

import './ef399-emotion-live-replay.local.test.mjs';
