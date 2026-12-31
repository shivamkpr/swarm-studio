import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { askCopilot, cliArgs, connect, findCopilot, runtimes } from '../lib/providers.js';
import { standIn } from './stand-in.js';

const never = () => new AbortController().signal;
const prompt = { system: 'You write the final result', data: 'DATA\n{}' };
const local = (ai, options = {}) => [{ runtime: 'ollama', model: 'stand-in:latest' }, { ollamaPort: ai.port, path: '', ...options }, never()];

async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), 'swarm-test-'));
  t.after(() => rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return path;
}

test('local models are listed, and cloud models are refused however they are named', async t => {
  const ai = await standIn({ models: ['small:1b', 'big:cloud', { name: 'remote:1', remote_host: 'https://example.org' }] });
  t.after(ai.close);
  const { ollama, copilot } = await runtimes({ ollamaPort: ai.port, path: '' }, never());
  assert.deepEqual(ollama, { ready: true, models: ['small:1b'] });
  assert.equal(copilot.ready, false);
  await assert.rejects(connect({ runtime: 'ollama', model: 'big:cloud' }, { ollamaPort: ai.port }, never()), /installed on this computer/);
  const hidden = await standIn({ show: { remote_model: 'x' } });
  t.after(hidden.close);
  await assert.rejects(connect(...local(hidden)), /runs in the cloud/);
});

test('a slow model is reported as slow, and a missing one as missing', async t => {
  const ai = await standIn({ script: { solo: () => ({ hang: true }) } });
  t.after(ai.close);
  const runtime = await connect(...local(ai, { callLimit: 150 }));
  await assert.rejects(runtime.generate(prompt, never()), { code: 'timeout' });
  ai.close();
  await assert.rejects(runtime.generate(prompt, never()), { code: 'unreachable' });
});

test('a request that Ollama drops is sent again twice at most, and one it refuses isn’t', async t => {
  const replies = [500, 500, null, 500, 500, 500, 400];
  const ai = await standIn({ script: { solo: ({ count }) => replies[count - 1] ? { status: replies[count - 1], error: 'model runner has unexpectedly stopped' } : 'Fine' } });
  t.after(ai.close);
  const runtime = await connect(...local(ai, { pause: 1 }));
  assert.equal((await runtime.generate(prompt, never())).text, 'Fine');
  for (const calls of [6, 7]) {
    await assert.rejects(runtime.generate(prompt, never()), /unexpectedly stopped/);
    assert.equal(ai.calls.length, calls);
  }
});

test('replies stream in, report usage, and warn when something was cut off', async t => {
  const replies = [{ text: 'All good' }, { text: 'Cut', reason: 'length' }, { text: 'Full', promptTokens: 7900 }, { text: 'Half', cut: true }];
  const ai = await standIn({ show: { capabilities: ['completion', 'thinking'] }, script: { solo: ({ count }) => replies[count - 1] } });
  t.after(ai.close);
  const runtime = await connect(...local(ai));
  const first = await runtime.generate({ ...prompt, schema: { type: 'object' } }, never());
  assert.equal(first.text, 'All good');
  assert.ok(first.tokens.in > 0 && first.tokens.out > 0);
  assert.equal(first.warning, null);
  const { body } = ai.calls[0];
  assert.deepEqual([body.think, body.format.type, body.options.temperature, body.options.num_ctx], [false, 'object', 0, 8192]);
  assert.match((await runtime.generate(prompt, never())).warning, /cut off/);
  assert.match((await runtime.generate(prompt, never())).warning, /may not have fit/);
  await assert.rejects(runtime.generate(prompt, never()), /./);
});

test('stopping a local run also closes the request to the model', async t => {
  const ai = await standIn({ script: { solo: () => ({ hang: true }) } });
  t.after(ai.close);
  const runtime = await connect(...local(ai));
  const stop = new AbortController();
  const waiting = runtime.generate(prompt, stop.signal);
  waiting.catch(() => {});
  while (!ai.calls.length) await wait(10);
  stop.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await wait(50);
  assert.equal(ai.calls[0].closed, true);
});

// A fake command-line tool that starts a helper process, as the real one can.
async function fakeCopilot(dir, body) {
  const script = join(dir, 'fake.mjs');
  await writeFile(script, body);
  if (process.platform === 'win32') await writeFile(join(dir, 'copilot.cmd'), '@"' + process.execPath + '" "' + script + '" %*\r\n');
  else await writeFile(join(dir, 'copilot'), '#!/bin/sh\nexec "' + process.execPath + '" "' + script + '" "$@"\n', { mode: 0o755 });
  return findCopilot([join(dir, 'nothing-here'), dir].join(delimiter));
}

test('Copilot starts from a script-only install, gets the prompt on standard input and only fixed arguments', async t => {
  const dir = await folder(t);
  const file = await fakeCopilot(dir, 'let t="";process.stdin.on("data",c=>t+=c).on("end",()=>console.log(JSON.stringify({args:process.argv.slice(2),t})))');
  assert.equal(dirname(file), dir);
  const { text } = await askCopilot(file, { system: 'Rules & "quotes"', data: 'Notes %PATH%' }, never());
  const seen = JSON.parse(text);
  assert.deepEqual(seen.args, cliArgs);
  assert.equal(seen.t.trim(), 'Rules & "quotes"\n\nNotes %PATH%');
});

test('stopping Copilot ends its helper processes and removes the temporary folder', async t => {
  const dir = await folder(t);
  const pidFile = join(dir, 'helper.pid').replaceAll('\\', '/');
  const file = await fakeCopilot(dir, 'import{spawn}from"node:child_process";import{writeFileSync}from"node:fs";' +
    'const c=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});writeFileSync("' + pidFile + '",String(c.pid));setInterval(()=>{},1000);');
  const before = new Set(await readdir(tmpdir()));
  const stop = new AbortController();
  const waiting = askCopilot(file, prompt, stop.signal);
  waiting.catch(() => {});
  while (!(await readdir(dir)).includes('helper.pid')) await wait(30);
  await wait(50);
  const pid = Number(await import('node:fs/promises').then(fs => fs.readFile(pidFile, 'utf8')));
  assert.doesNotThrow(() => process.kill(pid, 0));
  stop.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await wait(300);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.deepEqual((await readdir(tmpdir())).filter(n => n.startsWith('swarm-text-') && !before.has(n)), []);
});

test('a Copilot call that takes too long says so', async t => {
  const file = await fakeCopilot(await folder(t), 'setInterval(()=>{},1000)');
  await assert.rejects(askCopilot(file, prompt, never(), 400), { code: 'timeout' });
});
