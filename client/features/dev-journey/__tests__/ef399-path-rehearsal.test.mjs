import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const {createDemoRepository, DEMO_NUMBER, PATH_REHEARSAL} = require('../../synthetic-demo/repository.js');
const [mood, meeting, follow, friend, mint] = PATH_REHEARSAL;
function setup(allowPathRehearsal = true) {
  const values = new Map();
  const repo = createDemoRepository({getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v)}, {allowPathRehearsal});
  const {session} = repo.login(repo.requestCode(DEMO_NUMBER));
  return {repo, session, send: text => repo.rehearsePathTurn(session, text)};
}
test('no path for vague mood, unrelated small talk or arbitrary input', () => {
  const {repo, send} = setup();
  const before = repo.snapshot();
  for (const sample of [mood, mint, '虚构手机号 19900000000', '会议，但不是已定义场景']) assert.deepEqual(send(sample).snapshot, before);
});
test('one unconfirmed event, merged follow-up, two events grouped, no chat transcript', () => {
  const {send} = setup();
  assert.equal(send(follow).snapshot.patterns.length, 0);
  const first = send(meeting);
  assert.equal(first.similar, false);
  const firstMode = first.snapshot.patterns[0];
  assert.equal(firstMode.pattern.decision, 'uncertain');
  assert.equal(firstMode.path.length, 1);
  assert.equal(firstMode.path[0].userConfirmed, false);
  const merged = send(follow);
  const [event] = merged.snapshot.patterns[0].path;
  assert.equal(merged.snapshot.patterns[0].path.length, 1);
  assert.equal(event.entryId, firstMode.path[0].entryId);
  assert.match(event.explanation, /直接问了大家/);
  assert.equal(send(follow).snapshot.revision, merged.snapshot.revision);
  const second = send(friend);
  assert.equal(second.similar, true);
  assert.equal(second.snapshot.patterns.length, 1);
  assert.equal(second.snapshot.patterns[0].path.length, 2);
  assert.equal(send(friend).similar, false);
  assert.deepEqual(send(mint).snapshot, second.snapshot);
  assert.ok(PATH_REHEARSAL.every(input => !JSON.stringify(second.snapshot).includes(input)));
});
test('do not reattach or alter an unlinked episode', () => {
  const {repo, session, send} = setup();
  const {pattern, path} = send(meeting).snapshot.patterns[0];
  const [entry] = path;
  const changed = repo.updatePath(session, pattern.patternId, entry.entryId, {linked: false}, entry.version);
  assert.deepEqual(send(meeting).snapshot, changed);
  assert.deepEqual(send(follow).snapshot, changed);
  assert.equal(send(friend).similar, false);
});
test('explicit edits survive, and rehearsal scope and session are required', () => {
  const {repo, session, send} = setup();
  assert.throws(() => repo.rehearsePathTurn('unknown', meeting));
  const {pattern, path} = send(meeting).snapshot.patterns[0];
  const [entry] = path;
  const edited = repo.updatePath(session, pattern.patternId, entry.entryId, {explanation:'我自己的备注。'}, entry.version);
  assert.deepEqual(send(follow).snapshot, edited);
  repo.logout();
  assert.throws(() => send(friend));
  assert.throws(() => setup(false).send(meeting));
});

test('first event has a single-episode title; a user edit is never overwritten', () => {
  const {repo, session, send} = setup();
  const {pattern} = send(meeting).snapshot.patterns[0];
  assert.match(pattern.name,/^这次/);
  const edited = repo.updatePattern(session, pattern.patternId, {name:'我改的标题'}, pattern.version);
  assert.equal(edited.patterns[0].pattern.name,'我改的标题');
  assert.equal(send(friend).snapshot.patterns[0].pattern.name,'我改的标题');
});
