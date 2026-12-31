// A scripted stand-in for Ollama. It speaks the same local protocol but contains no AI.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const kindOf = system =>
  system.startsWith('You design') ? 'design' : system.startsWith('You coordinate') ? 'plan'
    : system.startsWith('You check facts') ? 'facts' : system.startsWith('You check') ? 'check' : system.startsWith('Improve') ? 'revise'
      : system.includes('Weigh the drafts') ? 'edit' : system.startsWith('You write') ? 'solo' : 'work';

const checksIn = system => (system.split('Checks:\n')[1] ?? '').split('\n').filter(l => /^\d+\. /.test(l)).length;

const usual = {
  design: () => JSON.stringify({
    kind: 'plan', one_agent_enough: false, reason: 'Three separate questions need answering before anyone can decide.', name: 'Garden planners', pattern: 'parallel',
    roles: [{ name: 'Plant picker', task: 'Choose plants that suit the light and soil in the notes.' }, { name: 'Budget keeper', task: 'Keep the plan inside the money available.' }],
    deliverable: 'A one-page planting plan with costs.', criteria: ['Names the plants', 'Stays inside the budget', 'Says what to do first']
  }),
  plan: () => JSON.stringify({ jobs: [{ role: 1, focus: 'Who asked?' }, { role: 3, focus: 'When to stop?' }] }),
  check: ({ system }) => JSON.stringify({ checks: Array.from({ length: checksIn(system) }, (_, i) => ({ n: i + 1, met: true, why: 'It is there.' })) }),
  facts: ({ data }) => JSON.stringify(Object.fromEntries(JSON.parse(data.slice('DATA\n'.length)).sentences.map((_, i) => [i + 1, 'note 1']))),
  work: ({ system }) => 'Finding from ' + system.match(/You are (.+?)\./)[1] + ' [1].',
  edit: () => 'Run one short class next week [1, 2].', solo: () => 'Run one short class this week [2].', revise: () => 'Run one short class and stop below three bookings [1].'
};

// `script` may override any kind with a function of { system, data, count } that returns text, or
// { status, error } or { hang: true } or { delay, text }.
export async function standIn({ script = {}, models = ['stand-in:latest'], show = {}, port = 0 } = {}) {
  const calls = [];
  const seen = {};
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    const json = (value, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (req.url === '/api/tags') return json({ models: models.map(m => typeof m === 'string' ? { name: m } : m) });
    if (req.url === '/api/show') return json({ capabilities: ['completion'], model_info: { 'test.context_length': 32768 }, ...show });
    const [system, data] = body.messages.map(m => m.content);
    const kind = kindOf(system);
    const count = seen[kind] = (seen[kind] ?? 0) + 1;
    const call = { kind, system, data, count, body, closed: false };
    calls.push(call);
    res.on('close', () => { call.closed = !res.writableEnded; });
    const made = (script[kind] ?? usual[kind])({ system, data, count });
    const reply = typeof made === 'string' ? { text: made } : made;
    if (reply.hang) return;
    if (reply.delay) await wait(reply.delay);
    if (res.destroyed) return;
    if (reply.status) return json({ error: reply.error }, reply.status);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const half = Math.ceil(reply.text.length / 2);
    for (const part of [reply.text.slice(0, half), reply.text.slice(half)]) res.write(JSON.stringify({ message: { role: 'assistant', content: part }, done: false }) + '\n');
    if (reply.cut) return res.destroy();
    res.end(JSON.stringify({
      message: { content: '' }, done: true, done_reason: reply.reason ?? 'stop',
      prompt_eval_count: reply.promptTokens ?? Math.ceil((system.length + data.length) / 4), eval_count: Math.ceil(reply.text.length / 4)
    }) + '\n');
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return { port: server.address().port, calls, close: () => { server.closeAllConnections(); server.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await standIn({ port: Number(process.argv[2] ?? 11434) });
  console.log('Scripted stand-in for Ollama on http://127.0.0.1:' + port + '. No AI is running.');
}
