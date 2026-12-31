import { sample } from './lib/templates.js';
import { buildView } from './views/build.js';
import { recordView } from './views/history.js';
import { judgeView, progressView, revealView, unfinishedView } from './views/result.js';
import { blank, startView } from './views/start.js';
import { Offline, api, ask, clock, complain, el, wait } from './views/ui.js';

const main = document.getElementById('main'), pill = document.getElementById('job');
const draftKey = 'swarm.draft.2';
const newDraft = () => ({ id: null, version: null, team: blank(), advice: null, dirty: false });

const app = {
  demo: false, state: null, runtimes: null, job: null, seenJob: null, onAi: null, aiOpen: false,
  ai: { runtime: 'none', model: null, chosen: false }, who: 'both', brief: { goal: '', notes: '' }, draft: newDraft(),

  // Unsaved work survives a reload. Results are already on disk.
  keep() {
    const { ai, who, brief, draft, seenJob } = app;
    try { localStorage.setItem(draftKey, JSON.stringify({ ai, who, brief, draft, seenJob })); } catch { /* Storage can be blocked. The page still works. */ }
  },
  // The browser holds its own copy of the goal and notes, so deleting runs has to clear that too.
  forgetBrief(only) {
    if (only && (only.goal !== app.brief.goal || only.notes !== app.brief.notes)) return;
    app.brief = { goal: '', notes: '' };
    app.keep();
  },
  seen(job) {
    app.seenJob = job.id;
    app.keep();
    drawPill();
  },
  // Also how a second tab finds out that something is running.
  async refresh() {
    app.state = await api('GET', 'state');
    app.job = app.state.job;
    if (app.job?.status === 'working') watch().catch(() => {});
    drawPill();
  },
  async lookForAi() {
    app.runtimes = await api('GET', 'runtimes');
    const { ollama, copilot } = app.runtimes, { ai } = app;
    const usable = { ollama: ollama.ready, copilot: copilot.ready, none: true }[ai.runtime];
    // Never pick a hosted AI on the user's behalf.
    if (!usable || (ai.runtime === 'none' && !ai.chosen)) ai.runtime = ollama.ready ? 'ollama' : 'none';
    if (!ollama.models.includes(ai.model)) ai.model = ollama.models[0] ?? null;
    app.onAi?.();
  },

  // Asks before anything leaves this computer, then starts the job. Returns null if the user says no.
  async launch(path, body, { title, detail, runtime = app.ai.runtime }) {
    const hosted = runtime === 'copilot';
    if (hosted && !await ask({ title, body: detail, yes: 'Send it' })) return null;
    const result = await api('POST', path, { ...body, runtime, model: app.ai.model, confirmed: hosted });
    watch().catch(() => {});
    return result;
  },
  async follow(onTick) {
    listeners.add(onTick);
    try { return await watch(); } finally { listeners.delete(onTick); }
  },
  async stop() {
    try { await api('POST', 'stop'); } catch (error) { complain(error); }
  },

  async openTeam(team, brief, { id = null, advice = null, unsaved = false } = {}) {
    if (app.draft.dirty && !await ask({ title: 'Replace the team you’re editing?', body: '“' + (app.draft.team.name || 'Untitled team') + '” has changes you haven’t saved.', yes: 'Replace it', no: 'Keep editing' })) return false;
    const { name, mode, form = 'answer', roles, finish, criteria, required = '', retry = true, refine = true, lessons = [] } = structuredClone(team);
    app.draft = { id, version: id ? team.version : null, team: { name, mode, form, roles, finish, criteria, required, retry, refine, lessons }, advice, dirty: unsaved };
    app.brief = { goal: brief.goal, notes: brief.notes };
    app.keep();
    if (location.hash === '#/build') await route();
    else location.hash = '#/build';
    return true;
  },
  async openDraft(job) {
    const { team, advice } = job.result;
    if (await app.openTeam(team, job.brief, { advice, unsaved: true })) app.seen(job);
  },
  // A lesson changes the saved team, so the copy open in the editor has to follow or it would undo it.
  syncDraft(team) {
    if (app.draft.id !== team.id) return;
    app.draft.version = team.version;
    app.draft.team.lessons = structuredClone(team.lessons);
    app.keep();
  },
  // Another tab may have saved a newer version. The user decides which one stays.
  async settle(send) {
    try { return await send(false); }
    catch (error) {
      if (error.code !== 'stale') throw error;
      if (await ask({ title: 'Which version do you want to keep?', body: error.message + ' Keeping yours replaces it, including any lesson added since.', yes: 'Keep mine', no: 'Open the newer one' })) return send(true);
      await app.refresh();
      const newer = app.state.teams.find(t => t.id === app.draft.id);
      app.draft.dirty = false;
      if (newer) await app.openTeam(newer, app.brief, { id: newer.id });
      return null;
    }
  },
  async showRun(run, fresh = false) {
    if (run.id !== 'sample') await app.refresh();
    show(run.judged ? revealView(app, run, fresh) : judgeView(app, run), run.judged ? 'Result' : 'Choose');
  },
  judgeSample({ choice, scores, reason }) {
    const [a, b] = sampleOrder;
    return { ...sample, order: sampleOrder, blind: false, judged: { choice: { 1: a, 2: b }[choice] ?? choice, scores: { [a]: scores[0], [b]: scores[1] }, reason, blind: true } };
  },
  route: () => route()
};

const sampleOrder = Math.random() < 0.5 ? ['team', 'solo'] : ['solo', 'team'];
const listeners = new Set();
let polling = null;

// One loop follows the current job, whichever page is open.
function watch() {
  polling ??= (async () => {
    try {
      for (;;) {
        const job = app.job = await api('GET', 'job');
        listeners.forEach(tell => job && tell(job));
        drawPill();
        if (job?.status !== 'working') return job;
        await wait(700);
      }
    } finally { polling = null; }
  })();
  return polling;
}

const doing = { run: 'Running', design: 'Drafting a team', revise: 'Changing a result' };
const good = { run: 'Results are ready', design: 'Your team draft is ready', revise: 'Your change is ready' };
const bad = { run: 'The run needs a look', design: 'The draft didn’t finish', revise: 'The change didn’t finish' };

function drawPill() {
  const { job } = app, working = job?.status === 'working';
  const target = job?.run ? '#/run/' + job.run : '#/';
  pill.hidden = !job || location.hash === target || (target === '#/' && !location.hash) || (!working && (job.status === 'stopped' || job.id === app.seenJob));
  if (pill.hidden) return;
  pill.href = target;
  pill.textContent = working ? doing[job.kind] + ' ' + clock(job.seconds) : (job.status === 'done' && job.result?.outcome !== 'failed' ? good : bad)[job.kind];
}

function show(page, title) {
  document.querySelector('.message.bad')?.remove();
  main.replaceChildren(page);
  document.title = title + ' · Swarm Studio';
  main.querySelector('h1')?.focus({ preventScroll: true });
  scrollTo(0, 0);
}

let turn = 0;
async function openRun(id, mine) {
  if (id === 'sample') {
    return app.showRun({ ...sample, blind: true, results: sampleOrder.map(side => ({ text: sample.entries[side].text, flags: sample.entries[side].flags })) });
  }
  let run = await api('GET', 'runs/' + id);
  if (run.status === 'running') {
    const job = await api('GET', 'job');
    if (mine !== turn) return;
    if (job?.run === id) {
      const { page, update } = progressView(app, job);
      show(page, 'Running');
      await app.follow(now => { if (mine === turn) update(now); });
      if (mine !== turn) return;
    }
    run = await api('GET', 'runs/' + id);
  }
  if (mine !== turn) return;
  if (['done', 'partial'].includes(run.status)) await app.showRun(run);
  else {
    await app.refresh();
    show(unfinishedView(app, run), 'Run');
  }
  if (app.job?.run === id && app.job.status !== 'working') app.seen(app.job);
}

async function route() {
  if (location.hash && !location.hash.startsWith('#/')) return;
  const mine = ++turn;
  const [, page = '', id] = location.hash.split('/');
  app.onAi = null;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.getAttribute('href') === '#/' + (page === 'run' ? 'record' : page)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  drawPill();
  try {
    if (page === 'run' && id) return await openRun(id, mine);
    if (!app.demo) await app.refresh();
    if (mine !== turn) return;
    if (page === 'build') show(buildView(app), 'Team');
    else if (page === 'record' && !app.demo) show(recordView(app), 'Record');
    else show(startView(app), 'New job');
  } catch (error) {
    if (mine !== turn) return;
    show(el('div', { class: 'empty' }, el('h1', { tabIndex: -1 }, error instanceof Offline ? 'Swarm Studio isn’t running' : 'That page couldn’t be opened'), el('p', null, error.message), el('a', { href: '#/' }, 'Back to the start')), 'Problem');
  }
}

try {
  const kept = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
  if (kept?.draft?.team?.roles && kept.brief) Object.assign(app, { ai: kept.ai, who: kept.who ?? (kept.compare === false ? 'team' : 'both'), brief: kept.brief, draft: { ...kept.draft, team: { form: 'answer', ...kept.draft.team } }, seenJob: kept.seenJob ?? null });
} catch { /* A damaged draft is not worth blocking the page. */ }

try { await app.refresh(); }
catch (error) {
  // Only a plain web host answers without the app behind it. A local error is shown as an error.
  app.demo = error instanceof Offline && error.hosted;
  // There are no saved runs online, so there's no record to open.
  if (app.demo) document.querySelector('nav a[href="#/record"]').hidden = true;
}
addEventListener('hashchange', route);
await route();
if (!app.demo) {
  app.lookForAi().catch(() => {});
  addEventListener('focus', () => app.refresh().catch(() => {}));
}
