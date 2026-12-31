import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { draftTeam } from './lib/design.js';
import { Problem, changeCalls, rehearse, reviseByRequest, runJob, stopReason } from './lib/engine.js';
import { connect, runtimes } from './lib/providers.js';
import { trackRecord } from './lib/record.js';
import { budget, sameTeam, validateBrief, validateTeam, workers } from './lib/spec.js';
import { openStore } from './lib/store.js';

const files = new Map([
  ['/', ['index.html', 'text/html']], ['/studio.css', ['studio.css', 'text/css']], ['/mark.svg', ['mark.svg', 'image/svg+xml']],
  ...['app.js', 'views/ui.js', 'views/map.js', 'views/start.js', 'views/build.js', 'views/result.js', 'views/history.js',
    'lib/spec.js', 'lib/templates.js'].map(name => ['/' + name, [name, 'text/javascript']])
]);

const refuse = (status, message) => Object.assign(new Error(message), { status });
const busy = () => refuse(409, 'Something is already running. Wait for it, or stop it first.');

async function readBody(req) {
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64000) throw refuse(413, 'That is too much text for one request.');
  }
  try { return JSON.parse(raw || '{}') ?? {}; }
  catch { throw refuse(400, 'That request couldn’t be read.'); }
}

// Until the user has chosen, a comparison never carries the order, the authors or how anything was made.
export function view(run) {
  const { id, at, team, brief, label, runtime, compare, status, judged } = run;
  const basics = { id, at, team, brief, label, runtime, compare, status };
  if (status === 'running') return { ...basics, blind: false };
  if (judged || !(compare && run.entries.team && run.entries.solo)) return { ...run, blind: false };
  return { ...basics, blind: true, results: run.order.map(side => ({ text: run.entries[side].text, flags: run.entries[side].flags })) };
}

// Files can be edited by hand or damaged. One bad file must not take the others down with it.
const real = value => !Number.isNaN(Date.parse(value));
const valid = {
  teams: team => !!validateTeam(team) && Number.isInteger(team.version) && real(team.saved),
  runs: run => !!validateBrief(run.brief) && !!validateTeam(run.team) && Number.isInteger(run.team.version) && real(run.at) && typeof run.status === 'string' &&
    [run.trace, run.revisions].every(Array.isArray) && typeof run.problems === 'object' && typeof run.entries === 'object' &&
    Object.values(run.entries).every(e => typeof e.text === 'string' && Array.isArray(e.flags) && Array.isArray(e.warnings) && e.usage) &&
    (!Object.keys(run.entries).length || Array.isArray(run.order)) && (!run.judged || typeof run.judged.scores === 'object')
};

export function studio({ home, ollamaPort = Number(process.env.SWARM_OLLAMA_PORT ?? 11434), path, callLimit } = {}) {
  const store = openStore(home, valid);
  const reach = { ollamaPort, path, callLimit };
  let job = null, stop = null, finished = Promise.resolve(), queue = Promise.resolve();

  // Reads and writes that belong together run one at a time, so two tabs can't undo each other's work.
  function exclusive(task) {
    const turn = queue.then(task);
    queue = turn.catch(() => {});
    return turn;
  }

  const shown = run => run.status === 'running' && !(job?.status === 'working' && job.run === run.id) ? { ...run, status: 'interrupted' } : run;
  const jobView = () => job && { ...job, seconds: Math.round(((job.ended ?? Date.now()) - job.began) / 1000) };

  // `prepare` runs once an AI is connected and before the browser hears back, so whatever it saves is already on disk.
  async function begin(kind, choice, most, prepare) {
    if (job?.status === 'working') throw busy();
    if (choice.runtime === 'copilot' && choice.confirmed !== true) throw refuse(400, 'Confirm before sending anything to a hosted AI.');
    const mine = job = { id: randomUUID(), kind, status: 'working', began: Date.now(), used: 0, most, steps: [] };
    const control = stop = new AbortController();
    let runtime, task;
    try {
      runtime = await connect(choice, reach, control.signal);
      control.signal.throwIfAborted();
      const ready = await prepare(runtime);
      Object.assign(mine, ready.about);
      task = ready.task;
    } catch (error) {
      // Nothing started, and whoever asked gets the reason directly.
      job = null;
      throw control.signal.aborted ? refuse(409, 'Stopped before it started.') : error;
    }
    const signal = AbortSignal.any([control.signal, AbortSignal.timeout(runtime.runMinutes * 60000)]);
    const live = [];
    const onStep = (step, used) => {
      if (!live.includes(step)) live.push(step);
      mine.used = used;
      // Names and progress only. Text stays on the server until the run can be shown.
      mine.steps = live.map(({ side, name, kind: does, state }) => ({ side, name, kind: does, state }));
    };
    finished = task({ runtime, signal, onStep }).then(
      result => Object.assign(mine, { status: signal.aborted ? 'stopped' : 'done', result }),
      error => Object.assign(mine, signal.aborted ? { status: 'stopped', problem: stopReason(signal, runtime.runMinutes) } : { status: 'failed', problem: error.message })
    ).then(() => { mine.ended = Date.now(); });
    return jobView();
  }

  async function saveTeam(input) {
    const definition = validateTeam(input);
    const { items } = await store.list('teams');
    const old = items.find(t => t.id === input.id);
    if (old && sameTeam(old, definition)) return old;
    if (old && Number.isInteger(input.version) && input.version !== old.version && input.force !== true) {
      throw Object.assign(refuse(409, '“' + old.name + '” has changed since you opened it. It’s now version ' + old.version + '.'), { code: 'stale' });
    }
    let { name } = definition;
    for (let n = 2; items.some(t => t.id !== old?.id && t.name.toLowerCase() === name.toLowerCase()); n++) name = definition.name.slice(0, 52) + ' ' + n;
    const team = { ...definition, name, id: old?.id ?? randomUUID(), version: (old?.version ?? 0) + 1, saved: new Date().toISOString() };
    await store.save('teams', team);
    return team;
  }

  async function start(input) {
    const brief = validateBrief(input.brief);
    // A page left open since before an update still says `compare`.
    const { who = input.compare === false ? 'team' : 'both' } = input;
    if (!Object.hasOwn(workers, who)) throw refuse(400, 'Choose who does the job.');
    const { most } = budget(validateTeam(input.team), who, brief.notes);
    let team;
    const started = await begin('run', input, most, async runtime => {
      team = await exclusive(() => saveTeam(input.team));
      const run = {
        id: randomUUID(), at: new Date().toISOString(), team, brief, runtime: input.runtime, model: input.model ?? null, label: runtime.label, compare: who === 'both',
        order: null, status: 'running', entries: {}, problems: {}, trace: [], judged: null, revisions: []
      };
      // Saved first, so a crash or restart leaves a visible, unfinished run.
      await store.save('runs', run);
      return {
        about: { run: run.id, who, team: { name: team.name, mode: team.mode, roles: team.roles.map(r => r.name), refine: team.refine } },
        async task(context) {
          Object.assign(run, await runJob({ team, brief, who }, context));
          // Drawn only now, so there is no answer to leak while the work is still going.
          run.order = randomInt(2) ? ['team', 'solo'] : ['solo', 'team'];
          await store.save('runs', run);
          return { run: run.id, outcome: run.status };
        }
      };
    });
    return { job: started, team };
  }

  async function judge(id, input) {
    const run = await store.load('runs', id);
    if (run.judged) throw refuse(409, 'You’ve already chosen. The answer has been shown, so this choice can’t change.');
    const both = run.compare && run.entries.team && run.entries.solo;
    const sides = both ? run.order : Object.keys(run.entries);
    if (!sides.length) throw refuse(400, 'This run has no result to judge.');
    const choices = both ? { 1: sides[0], 2: sides[1], tie: 'tie', neither: 'neither' } : { use: 'use', reject: 'reject' };
    if (!Object.hasOwn(choices, input.choice ?? '')) throw refuse(400, both ? 'Choose a result, a tie or neither.' : 'Say whether you would use this result.');
    const scores = Object.fromEntries(sides.map((side, i) => {
      const given = Array.isArray(input.scores?.[i]) ? input.scores[i] : [];
      return [side, run.team.criteria.map((_, n) => [0, 0.5, 1].includes(given[n]) ? given[n] : null)];
    }));
    run.judged = {
      choice: choices[input.choice], scores, reason: String(input.reason ?? '').trim().slice(0, 240),
      blind: !!both && !sides.some(side => run.entries[side].reveals), at: new Date().toISOString()
    };
    await store.save('runs', run);
    return view(run);
  }

  async function revise(id, input) {
    const run = await store.load('runs', id);
    const side = ['team', 'solo'].find(s => s === input.side && run.entries[s]);
    const request = String(input.request ?? '').trim();
    if (!run.judged) throw refuse(400, 'Choose a result first.');
    if (!side) throw refuse(400, 'Choose which result to change.');
    if (!request || request.length > 480) throw refuse(400, 'Describe the change in 1 to 480 characters.');
    const before = run.revisions.filter(r => r.side === side), { text } = before.at(-1) ?? run.entries[side];
    return begin('revise', { runtime: run.runtime, model: run.model, confirmed: input.confirmed }, changeCalls, async () => ({
      about: { run: id },
      async task(context) {
        const revision = await reviseByRequest({ team: run.team, brief: run.brief, text, request, earlier: before.map(r => r.request) }, context);
        await exclusive(async () => {
          const fresh = await store.load('runs', id);
          fresh.revisions.push({ side, request, at: new Date().toISOString(), ...revision });
          await store.save('runs', fresh);
        });
        return { run: id, outcome: 'done' };
      }
    }));
  }

  async function addLesson(id, input) {
    const team = await store.load('teams', id);
    return saveTeam({ ...team, lessons: [...team.lessons, { text: input.text, run: input.run, at: new Date().toISOString() }] });
  }

  async function state() {
    const [teams, runs] = await Promise.all([store.list('teams'), store.list('runs')]);
    const newest = runs.items.map(shown).sort((a, b) => b.at.localeCompare(a.at));
    return {
      home: store.home, job: jobView(), damaged: [...teams.damaged, ...runs.damaged],
      teams: teams.items.sort((a, b) => b.saved.localeCompare(a.saved))
        .map(team => ({ ...team, record: trackRecord(newest.filter(r => r.team.id === team.id), team.version) })),
      runs: newest.map(run => ({
        id: run.id, at: run.at, team: { id: run.team.id, name: run.team.name, version: run.team.version }, goal: run.brief.goal,
        label: run.label, compare: run.compare, status: run.status, choice: run.judged?.choice ?? null
      }))
    };
  }

  async function route(method, pathname, req) {
    const [, api, kind, id, action] = pathname.split('/');
    if (api !== 'api') throw refuse(404, 'Not found.');
    const input = method === 'POST' ? await readBody(req) : {};
    const deleting = () => {
      if (job?.status === 'working' && job.run && (!id || job.run === id)) throw refuse(409, 'Stop the run before deleting it.');
    };
    switch ([method, kind, id && ':id', action].filter(Boolean).join(' ')) {
      case 'GET state': return state();
      case 'GET runtimes': return runtimes(reach, AbortSignal.timeout(5000));
      case 'GET job': return jobView();
      case 'POST stop':
        stop?.abort(new DOMException('Stopped', 'AbortError'));
        await finished;
        return jobView();
      case 'POST design': {
        const brief = validateBrief(input.brief);
        return begin('design', input, 2, async () => ({ about: { brief }, task: context => draftTeam(brief, context) }));
      }
      case 'POST rehearse': return rehearse({ team: validateTeam(input.team), brief: validateBrief(input.brief) });
      case 'POST run': return start(input);
      case 'POST teams': return exclusive(() => saveTeam(input));
      case 'POST teams :id lessons': return exclusive(() => addLesson(id, input));
      case 'DELETE teams :id': return exclusive(() => store.remove('teams', id));
      case 'GET runs :id': return view(shown(await store.load('runs', id)));
      case 'POST runs :id judge': return exclusive(() => judge(id, input));
      case 'POST runs :id revise': return revise(id, input);
      case 'DELETE runs :id': deleting(); return exclusive(() => store.remove('runs', id));
      case 'DELETE runs': deleting(); return exclusive(() => store.clear('runs'));
      default: throw refuse(404, 'Not found.');
    }
  }

  const server = createServer(async (req, res) => {
    const { port } = server.address();
    const host = '127.0.0.1:' + port, origin = 'http://' + host;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (req.method === 'GET' && req.headers.host === 'localhost:' + port) return res.writeHead(308, { Location: origin + '/' }).end();
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) return res.writeHead(403).end();
    const json = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value ?? null));
    try {
      const { pathname } = new URL(req.url, origin);
      if (req.method === 'GET' && files.has(pathname)) {
        const [name, type] = files.get(pathname);
        return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(await readFile(new URL(name, import.meta.url)));
      }
      // Only this page may change anything, even if another site is open in the same browser.
      const own = req.headers.origin === origin && (req.method !== 'POST' || req.headers['content-type'] === 'application/json');
      if (req.method !== 'GET' && !own) return res.writeHead(403).end();
      json(200, await route(req.method, pathname, req));
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      const expected = error.status || error instanceof Problem || error.constructor === Error;
      if (!expected) console.error(error);
      json(error.status ?? (expected ? 400 : 500), { error: expected ? error.message : 'Something went wrong. The terminal has the details.', code: error.code });
    }
  });

  // Ends any running model call and saves what finished before the server goes away.
  async function quit() {
    stop?.abort(new DOMException('Stopped', 'AbortError'));
    await finished;
    await queue;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  return { server, store, quit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, store, quit } = studio();
  const port = Number(process.env.PORT ?? 4317);
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Port ' + port + ' is already in use. Close the other copy, or choose a different port with the PORT setting.' : error.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Swarm Studio is running at http://127.0.0.1:' + port);
    console.log('Teams and runs are saved in ' + store.home);
    console.log('Press Ctrl+C to stop.');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => quit().finally(() => process.exit(0)));
}
