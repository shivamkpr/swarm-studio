import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { studio } from '../server.js';
import { validateTeam } from '../lib/spec.js';
import { templates } from '../lib/templates.js';
import { standIn } from './stand-in.js';

const [{ team, brief }] = templates;
const ai = { runtime: 'ollama', model: 'stand-in:latest' };

async function open(t, { script, home, callLimit } = {}) {
  const model = await standIn({ script });
  const folder = home ?? await mkdtemp(join(tmpdir(), 'swarm-home-'));
  const app = studio({ home: folder, ollamaPort: model.port, path: '', callLimit });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  const close = async () => { await app.quit(); model.close(); };
  t.after(async () => {
    await close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  async function api(method, path, body, headers = {}) {
    const res = await fetch(origin + '/api/' + path, {
      method, headers: { origin, 'content-type': 'application/json', ...headers }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  }
  async function finish() {
    for (;;) {
      const { body } = await api('GET', 'job');
      if (body.status !== 'working') return body;
      await wait(15);
    }
  }
  async function run(extra = {}) {
    const started = await api('POST', 'run', { team, brief, who: 'both', ...ai, ...extra });
    assert.equal(started.status, 200, started.text);
    const job = await finish();
    return { ...started.body, id: job.result?.run ?? job.run, end: job };
  }
  return { api, finish, run, origin, folder, model, app, close };
}

test('every file the page needs is served, by a path that also works online from a subfolder', async t => {
  const { origin } = await open(t), page = await (await fetch(origin + '/')).text();
  const needs = [...page.matchAll(/(?:src|href)="(?!#)([^"]+)"/g)].map(m => m[1]), seen = new Set();
  while (needs.length) {
    const name = needs.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    assert.doesNotMatch(name, /^\/|^[a-z]+:/i, name + ' would look outside the subfolder');
    const answer = await fetch(origin + '/' + name), text = await answer.text();
    assert.equal(answer.status, 200, name);
    assert.equal(text.replaceAll('\r\n', '\n'), (await readFile(new URL('../' + name, import.meta.url), 'utf8')).replaceAll('\r\n', '\n'));
    if (name.endsWith('.js')) for (const [, path] of text.matchAll(/^import .* from '([^']+)';/gm)) needs.push(join(name, '..', path).replaceAll('\\', '/'));
  }
  assert.ok(seen.size > 9, [...seen].join());
});

test('a comparison stays blind until the user chooses, then shows who wrote what, once', async t => {
  const { api, run, model } = await open(t, { script: { facts: () => '{"1":"unbacked"}' } });
  const { id, team: saved } = await run();
  assert.equal(saved.version, 1);
  const hidden = await api('GET', 'runs/' + id);
  assert.equal(hidden.body.blind, true);
  assert.deepEqual(Object.keys(hidden.body.results[0]), ['text', 'flags']);
  assert.doesNotMatch(hidden.text, /"(?:entries|order|trace|usage|calls|solo|warnings|unbacked)"/);
  assert.doesNotMatch((await api('GET', 'state')).text, /"order"|"entries"/);

  const teamSlot = hidden.body.results.findIndex(r => r.text === 'Run one short class next week [1, 2].') + 1;
  assert.ok(teamSlot > 0);
  assert.equal((await api('POST', 'runs/' + id + '/judge', { choice: '3' })).status, 400);
  const open1 = await api('POST', 'runs/' + id + '/judge', { choice: String(teamSlot), scores: [[1, 0.5, 9], []], reason: 'Clearer' });
  assert.equal(open1.body.judged.choice, 'team');
  assert.equal(open1.body.judged.blind, true);
  assert.deepEqual(open1.body.judged.scores[open1.body.order[0]], [1, 0.5, null, null]);
  assert.ok(open1.body.entries.team.usage.calls > open1.body.entries.solo.usage.calls);
  assert.deepEqual(open1.body.entries.solo.unbacked, [{ sentence: 'Run one short class this week.', part: 'Run one short class this week.' }]);
  assert.equal((await api('POST', 'runs/' + id + '/judge', { choice: '1' })).status, 409);
  assert.equal((await api('GET', 'state')).body.teams[0].record.team, 1);
  assert.ok(model.calls.every(c => c.body.model === 'stand-in:latest'));
});

test('nothing about the order exists while a run is working, and its page can be opened at once', async t => {
  const { api, finish } = await open(t, { script: { edit: () => ({ delay: 120, text: 'Team text [1].' }) } });
  const started = await api('POST', 'run', { team, brief, who: 'both', ...ai });
  const during = await api('GET', 'runs/' + started.body.job.run);
  assert.deepEqual([during.status, during.body.status], [200, 'running']);
  assert.doesNotMatch(during.text + started.text, /"(?:order|entries|trace)"/);
  assert.equal((await finish()).result.outcome, 'done');
});

test('a choice is recorded once even when several arrive together, and no lesson is lost', async t => {
  const { api, run } = await open(t);
  const { id, team: saved } = await run();
  const answers = await Promise.all(['1', '2', 'tie'].map(choice => api('POST', 'runs/' + id + '/judge', { choice })));
  assert.deepEqual(answers.map(a => a.status).sort(), [200, 409, 409]);
  await Promise.all(['One', 'Two', 'Three'].map(text => api('POST', 'teams/' + saved.id + '/lessons', { text })));
  assert.deepEqual((await api('GET', 'state')).body.teams[0].lessons.map(l => l.text).sort(), ['One', 'Three', 'Two']);
});

test('an old copy of a team cannot quietly replace a newer one', async t => {
  const { api } = await open(t);
  const first = (await api('POST', 'teams', team)).body;
  await api('POST', 'teams/' + first.id + '/lessons', { text: 'Name a price' });
  const old = await api('POST', 'teams', { ...first, name: 'Renamed' });
  assert.deepEqual([old.status, old.body.code], [409, 'stale']);
  assert.equal((await api('POST', 'run', { team: { ...first, name: 'Renamed' }, brief, ...ai })).body.code, 'stale');
  assert.equal((await api('GET', 'state')).body.teams[0].lessons.length, 1);
  assert.equal((await api('POST', 'teams', { ...first, name: 'Renamed', force: true })).body.version, 3);
});

test('a start that fails or arrives twice leaves no extra teams or runs behind', async t => {
  const { api, model, finish } = await open(t);
  const both = await Promise.all([1, 2].map(() => api('POST', 'run', { team, brief, who: 'team', ...ai })));
  assert.deepEqual(both.map(b => b.status).sort(), [200, 409]);
  await finish();
  model.close();
  for (let i = 0; i < 3; i++) assert.match((await api('POST', 'run', { team: { ...team, name: 'Other' }, brief, ...ai })).body.error, /isn’t answering/);
  const { body } = await api('GET', 'state');
  assert.deepEqual([body.teams.length, body.runs.length], [1, 1]);
});

test('an approved lesson makes a new version and reaches both sides of the next run', async t => {
  const { api, run, model } = await open(t);
  const first = await run();
  await api('POST', 'runs/' + first.id + '/judge', { choice: 'neither' });
  const updated = (await api('POST', 'teams/' + first.team.id + '/lessons', { text: 'Name a price', run: first.id })).body;
  assert.equal(updated.version, 2);
  assert.equal(updated.lessons[0].run, first.id);
  model.calls.length = 0;
  const second = await run({ team: updated });
  assert.equal(second.team.version, 2, 'running an unchanged team must not create a version');
  for (const kind of ['edit', 'solo']) assert.match(model.calls.find(c => c.kind === kind).system, /1\. Name a price/);
});

test('a requested change is added beside the original and builds on the latest version', async t => {
  const { api, run, finish, model } = await open(t, { script: { revise: ({ count }) => 'Version ' + (count + 1) + ' [1].' } });
  const { id } = await run({ who: 'team' });
  assert.equal((await api('POST', 'runs/' + id + '/revise', { side: 'team', request: 'Shorter' })).status, 400);
  await api('POST', 'runs/' + id + '/judge', { choice: 'use' });
  for (const request of ['Shorter', 'Warmer']) {
    assert.equal((await api('POST', 'runs/' + id + '/revise', { side: 'team', request })).status, 200);
    await finish();
  }
  const { body } = await api('GET', 'runs/' + id);
  assert.equal(body.entries.team.text, 'Run one short class next week [1, 2].');
  assert.deepEqual(body.revisions.map(r => r.text), ['Version 2 [1].', 'Version 3 [1].']);
  assert.match(model.calls.filter(c => c.kind === 'revise')[1].data, /Version 2/);
});

test('one agent on its own can be judged and changed, and never counts as a comparison', async t => {
  const { api, run, finish } = await open(t);
  const { id } = await run({ who: 'solo' });
  const { body } = await api('GET', 'runs/' + id);
  assert.deepEqual([body.blind, Object.keys(body.entries)], [false, ['solo']]);
  assert.equal((await api('POST', 'runs/' + id + '/judge', { choice: '1' })).status, 400);
  await api('POST', 'runs/' + id + '/judge', { choice: 'use' });
  assert.equal((await api('POST', 'runs/' + id + '/revise', { side: 'solo', request: 'Shorter' })).status, 200);
  assert.equal((await finish()).result.outcome, 'done');
  assert.equal((await api('GET', 'state')).body.teams[0].record.total, 0);
  assert.equal((await api('POST', 'run', { team, brief, who: 'everyone', ...ai })).status, 400);
});

test('what an older version saved, or a page from it still sends, keeps working', async t => {
  const { api, app, run, finish, model } = await open(t);
  const { form, ...before } = validateTeam(team);
  const saved = { ...before, id: 'team-from-before', version: 3, saved: new Date().toISOString() };
  await app.store.save('teams', saved);
  const { id, team: used, end } = await run({ team: saved });
  assert.deepEqual([form, end.result.outcome, used.version, used.form], ['answer', 'done', 3, undefined]);
  await api('POST', 'runs/' + id + '/judge', { choice: 'tie' });
  await api('POST', 'runs/' + id + '/revise', { side: 'team', request: 'Shorter' });
  assert.equal((await finish()).status, 'done');

  model.calls.length = 0;
  await run({ who: undefined, compare: false });
  assert.ok(!model.calls.some(c => c.kind === 'solo'), 'only the team was asked for');
});

test('an AI-drafted team is returned for editing and nothing is saved or run', async t => {
  const { api, finish, model } = await open(t);
  await api('POST', 'design', { brief, ...ai });
  const job = await finish();
  assert.equal(job.result.team.name, 'Garden planners');
  assert.equal(job.result.advice.oneAgent, false);
  assert.equal((await api('GET', 'state')).body.teams.length, 0);
  assert.deepEqual(model.calls.map(c => c.kind), ['design']);
});

test('stopping keeps what finished, and the studio is ready for the next run', async t => {
  const { api, run, finish, model } = await open(t, { script: { edit: () => ({ hang: true }) } });
  const started = await api('POST', 'run', { team, brief, who: 'team', ...ai });
  while (!model.calls.some(c => c.kind === 'edit')) await wait(15);
  assert.equal((await api('POST', 'run', { team, brief, ...ai })).status, 409);
  assert.equal((await api('DELETE', 'runs')).status, 409);
  const stopped = (await api('POST', 'stop')).body;
  assert.equal(stopped.status, 'stopped');
  const { body } = await api('GET', 'runs/' + started.body.job.run);
  assert.equal(body.status, 'stopped');
  assert.match(body.problems.team, /^You stopped this run\.$/);
  assert.equal(body.trace.filter(s => s.kind === 'work' && s.output).length, 2);
  await finish();
  assert.equal((await api('POST', 'rehearse', { team, brief })).body.steps.at(-1).name, 'You');
});

test('teams, choices and runs survive a restart; a run cut short by a crash is marked as such', async t => {
  const one = await open(t);
  const { id } = await one.run();
  await one.api('POST', 'runs/' + id + '/judge', { choice: 'tie' });
  const saved = await one.app.store.load('runs', id);
  await one.app.store.save('runs', { ...saved, id: 'crashed-run-0001', status: 'running', judged: null, entries: {} });
  await one.close();
  const two = await open(t, { home: one.folder });
  const { body } = await two.api('GET', 'state');
  assert.equal(body.teams[0].record.tie, 1);
  assert.deepEqual(new Set(body.runs.map(r => r.status)), new Set(['done', 'interrupted']));
});

test('a damaged file is reported without hiding anything else', async t => {
  const { api, folder } = await open(t);
  await api('POST', 'teams', team);
  await writeFile(join(folder, 'teams', 'broken-team-1.json'), '{"id": "brok');
  await writeFile(join(folder, 'teams', 'empty-team-01.json'), '{"id": "empty-team-01"}');
  await mkdir(join(folder, 'runs'));
  await writeFile(join(folder, 'runs', 'abcdefgh.json'), '{"id": "abcdefgh"}');
  const { status, body } = await api('GET', 'state');
  assert.deepEqual([status, body.teams.length, body.damaged.sort()], [200, 1, ['abcdefgh.json', 'broken-team-1.json', 'empty-team-01.json']]);
  assert.match((await api('GET', 'runs/abcdefgh')).body.error, /damaged/);
  assert.equal((await api('POST', 'teams', team)).body.name, team.name + ' 2');
  assert.ok(!(await readdir(join(folder, 'teams'))).some(n => n.endsWith('.tmp')));
});

test('hosted AI needs a confirmation every time, and bad input never reaches a model', async t => {
  const { api, model } = await open(t);
  for (const [path, body, expected] of [
    ['run', { team, brief, runtime: 'copilot' }, /Confirm/], ['design', { brief, runtime: 'copilot' }, /Confirm/],
    ['run', { team, brief, runtime: 'ollama', model: 'other' }, /installed on this computer/],
    ['run', { team: { ...team, roles: [] }, brief, ...ai }, /specialists/], ['run', { team, brief: { goal: '' }, ...ai }, /goal is missing/]
  ]) {
    const reply = await api('POST', path, body);
    assert.equal(reply.status, 400);
    assert.match(reply.body.error, expected);
  }
  assert.equal((await api('POST', 'run', { team, brief: { goal: 'x', notes: 'y'.repeat(70000) }, ...ai })).status, 413);
  assert.equal(model.calls.length, 0);
});

test('other sites cannot read or change anything, and paths outside the app are not served', async t => {
  const { api, origin } = await open(t);
  assert.equal((await api('POST', 'teams', team, { origin: 'https://example.org' })).status, 403);
  assert.equal((await api('DELETE', 'runs', null, { origin: '' })).status, 403);
  assert.equal((await api('POST', 'teams', team, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await api('GET', 'runs/..%2F..%2Fsecret')).status, 404);
  for (const path of ['/server.js', '/lib/store.js', '/package.json', '/..%2Fserver.js']) assert.equal((await fetch(origin + path)).status, 404);
  const { port } = new URL(origin);
  const visit = host => new Promise(resolve => get({ port, host: '127.0.0.1', path: '/', headers: { host } }, res => { res.resume(); resolve(res); }));
  assert.equal((await visit('evil.example:' + port)).statusCode, 403);
  const friendly = await visit('localhost:' + port);
  assert.deepEqual([friendly.statusCode, friendly.headers.location], [308, origin + '/']);
});
