// The two ways to reach a model. Ollama is only ever called on this computer.
import { spawn } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Problem } from './engine.js';

const minutes = n => n * 60000;
const windows = process.platform === 'win32';

export const cliArgs = [
  '--model', 'auto', '--no-custom-instructions', '--disable-builtin-mcps',
  // An empty list would mean "use the defaults", so this names a tool that doesn't exist.
  '--available-tools', 'swarm_text_only', '--no-ask-user', '--sync-session=off', '--silent', '--no-color'
];

export async function findCopilot(path = process.env.PATH ?? '') {
  for (const folder of path.split(delimiter).filter(Boolean)) {
    for (const name of windows ? ['copilot.exe', 'copilot.cmd'] : ['copilot']) {
      const file = join(folder, name);
      if (await access(file).then(() => true, () => false)) return file;
    }
  }
  return null;
}

function launch(file, cwd) {
  const options = { cwd, windowsHide: true, detached: !windows, stdio: ['pipe', 'pipe', 'ignore'] };
  // Node can't start a .cmd file directly. The arguments are fixed, so nothing typed by a user reaches the shell.
  return /\.cmd$/i.test(file)
    ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', '""' + file + '" ' + cliArgs.join(' ') + '"'], { ...options, windowsVerbatimArguments: true })
    : spawn(file, cliArgs, options);
}

// The CLI may start helpers of its own, so stop the whole tree.
function end(child) {
  if (!child.pid) return;
  if (windows) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

export async function askCopilot(file, { system, data }, signal, limit = minutes(2)) {
  const cwd = await mkdtemp(join(tmpdir(), 'swarm-text-'));
  try {
    return await new Promise((resolve, reject) => {
      const timer = AbortSignal.timeout(limit);
      const child = launch(file, cwd);
      let output = '', tooLong = false;
      const quit = () => end(child);
      signal.addEventListener('abort', quit, { once: true });
      timer.addEventListener('abort', quit, { once: true });
      if (signal.aborted) quit();
      child.stdout.setEncoding('utf8').on('data', chunk => {
        output += chunk;
        if (output.length > 24000 && !tooLong) {
          tooLong = true;
          quit();
        }
      });
      child.on('error', () => reject(new Problem('not-installed', 'Copilot CLI couldn’t be started. Check that it is installed.')));
      child.on('close', code => {
        signal.removeEventListener('abort', quit);
        if (signal.aborted) reject(signal.reason);
        else if (timer.aborted) reject(new Problem('timeout', 'Copilot didn’t answer within ' + Math.round(limit / 1000) + ' seconds.'));
        else if (tooLong) reject(new Problem('bad-response', 'Copilot’s answer was far too long, so it was stopped.'));
        else if (code) reject(new Problem('bad-response', 'Copilot closed with an error. Check that you are signed in and have credits left.'));
        else resolve({ text: output });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(system + '\n\n' + data + '\n');
    });
  } finally {
    // Windows can hold the folder for a moment after the process ends.
    await rm(cwd, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }).catch(() => {});
  }
}

const away = 'Ollama isn’t answering on this computer. Start it, then try again.';

async function ollama(port, path, body, signal, read, limit) {
  const timer = AbortSignal.timeout(limit);
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
      signal: AbortSignal.any([signal, timer])
    });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      throw new Problem(response.status < 500 ? 'bad-response' : 'dropped', 'Ollama refused the request' + (error ? ': ' + String(error).slice(0, 200) : '.'));
    }
    return await read(response);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (timer.aborted) throw new Problem('timeout', path === 'chat'
      ? 'The model didn’t finish within ' + Math.round(limit / 60000) + ' minutes. Try a smaller model or fewer specialists.' : away);
    throw error instanceof Problem ? error : new Problem('unreachable', away);
  }
}

async function readStream(response) {
  let text = '', buffer = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const rows = buffer.split('\n');
    buffer = rows.pop();
    for (const row of rows.filter(Boolean)) {
      const part = JSON.parse(row);
      if (part.error) throw new Problem('bad-response', 'Ollama stopped: ' + String(part.error).slice(0, 200));
      text += part.message?.content ?? '';
      if (text.length > 24000) throw new Problem('bad-response', 'The answer was far too long, so it was stopped.');
      if (part.done) return { ...part, text };
    }
  }
  throw new Problem('bad-response', 'Ollama closed the connection before finishing.');
}

const quick = 4000;
export async function localModels(port, signal) {
  const { models = [] } = await ollama(port, 'tags', null, signal, r => r.json(), quick);
  return models.filter(m => !m.remote_model && !m.remote_host && !/cloud/i.test(m.name)).map(m => m.name);
}

export async function runtimes({ ollamaPort, path }, signal) {
  const [local, copilot] = await Promise.all([
    localModels(ollamaPort, signal).then(models => ({ models }), () => ({ models: [], problem: 'Ollama isn’t running on this computer.' })),
    findCopilot(path)
  ]);
  if (!local.problem && !local.models.length) local.problem = 'Ollama is running but has no local model yet.';
  return { ollama: { ready: !local.problem, ...local }, copilot: { ready: !!copilot, ...(copilot ? {} : { problem: 'Copilot CLI isn’t installed.' }) } };
}

export async function connect({ runtime, model }, { ollamaPort, path, callLimit, pause = 1000 }, signal) {
  if (runtime === 'copilot') {
    const file = await findCopilot(path);
    if (!file) throw new Problem('not-installed', 'Copilot CLI isn’t installed, or isn’t on your PATH.');
    return { label: 'GitHub Copilot CLI', concurrency: 3, runMinutes: 10, generate: (prompt, stop) => askCopilot(file, prompt, stop, callLimit) };
  }
  if (runtime !== 'ollama') throw new Problem('no-runtime', 'Choose an AI first.');
  if (!(await localModels(ollamaPort, signal)).includes(model)) throw new Problem('no-model', 'Choose a model that is installed on this computer.');
  const info = await ollama(ollamaPort, 'show', { model }, signal, r => r.json(), quick);
  if (info.remote_model || info.remote_host) throw new Problem('no-model', 'That model runs in the cloud. Choose one installed on this computer.');
  if (info.capabilities && !info.capabilities.includes('completion')) throw new Problem('no-model', 'That model can’t write text. Choose a chat model.');
  const longest = Object.entries(info.model_info ?? {}).find(([key]) => key.endsWith('.context_length'))?.[1] ?? 8192;
  const room = Math.min(8192, longest), reply = 1200;
  return {
    label: model + ' on this computer',
    // A home computer answers one request at a time. Queueing here keeps waiting out of each call's time limit.
    concurrency: 1, runMinutes: 30,
    async generate({ system, data, schema }, stop) {
      const ask = () => ollama(ollamaPort, 'chat', {
        model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: data }],
        ...(schema && { format: schema }), ...(info.capabilities?.includes('thinking') && { think: false }),
        options: { num_ctx: room, num_predict: reply, ...(schema && { temperature: 0 }) }
      }, stop, readStream, callLimit ?? minutes(5));
      // On a busy computer, Ollama sometimes drops a request before the model has seen it. Asking again usually works.
      const again = async error => {
        if (error.code !== 'dropped') throw error;
        await wait(pause, null, { signal: stop });
        return ask();
      };
      const result = await ask().catch(again).catch(again);
      const tokens = Number.isFinite(result.prompt_eval_count) ? { in: result.prompt_eval_count, out: result.eval_count ?? 0 } : null;
      const warning = tokens && tokens.in >= room - reply ? 'The notes and drafts may not have fit in this model’s memory.'
        : result.done_reason === 'length' ? 'The answer hit the length limit and may be cut off.' : null;
      return { text: result.text, tokens, warning };
    }
  };
}
