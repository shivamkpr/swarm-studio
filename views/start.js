import { templates } from '../lib/templates.js';
import { button, choices, clock, complain, el, field, keepFocus, link, plural, project } from './ui.js';

const ollamaHelp = 'https://docs.ollama.com/quickstart';
const copilotHelp = 'https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli';

// The AI choice stays folded away unless there is something to set up. Shared by the start page and the builder.
export function aiChoice(app, onchange) {
  const { ai } = app, { ollama, copilot } = app.runtimes ?? {};
  const using = { ollama: 'on this computer' + (ai.model ? ', ' + ai.model : ''), copilot: 'GitHub Copilot CLI', none: app.runtimes ? 'none yet' : 'looking…' }[ai.runtime];
  const pick = value => {
    Object.assign(ai, { runtime: value, chosen: true });
    app.keep();
    onchange();
  };
  const box = el('details', { class: 'ai', open: app.aiOpen, ontoggle: e => { app.aiOpen = e.target.open; } }, el('summary', null, 'AI: ' + using),
    choices('ai', 'Which AI should do the work?', [
      { value: 'ollama', label: 'On this computer', note: ollama?.ready ? 'Ollama is ready. Your notes stay here.' : ollama?.problem ?? 'Looking for Ollama…', disabled: !ollama?.ready },
      { value: 'copilot', label: 'GitHub Copilot CLI', note: copilot?.ready ? 'Hosted. Uses the account the CLI is signed in to, and may use credits.' : copilot?.problem ?? 'Looking for Copilot CLI…', disabled: !copilot?.ready },
      { value: 'none', label: 'No AI yet', note: 'Build and rehearse a team for free.' }
    ], ai.runtime, pick));
  if (ai.runtime === 'ollama' && ollama?.models.length) {
    box.append(field('Model', el('select', { name: 'model', onchange: e => { ai.model = e.target.value; app.keep(); onchange(); } }, ollama.models.map(name => el('option', { value: name, selected: name === ai.model }, name)))));
  }
  if (app.runtimes && !ollama?.ready) {
    box.append(el('p', { class: 'hint' }, 'To run a team you need ', link('Ollama', ollamaHelp), ' (free, on your computer) or ', link('Copilot CLI', copilotHelp), '. ',
      button('Look again', async () => { await app.lookForAi(); onchange(); }, { class: 'link' })));
  }
  return box;
}

export function startView(app) {
  const { brief } = app;
  const typed = key => ({ value: brief[key], oninput: e => { brief[key] = e.target.value; app.keep(); } });
  const goal = el('textarea', { rows: 3, maxLength: 640, placeholder: 'Choose one low-risk way to fill our empty evening classes.', ...typed('goal') });
  const notes = el('textarea', { rows: 5, maxLength: 4500, placeholder: 'Thursday has eight open seats.\nFour visitors asked for a shorter class.', ...typed('notes') });
  const elapsed = el('span', { 'aria-hidden': 'true' }), slot = el('div'), actions = el('div', { class: 'row' });
  const progress = el('p', { class: 'progress', hidden: true }, el('span', { role: 'status' }, 'Drafting a team…'), elapsed, button('Stop', () => app.stop(), { class: 'link' }));
  const page = el('div', { class: 'start' });

  async function follow() {
    progress.hidden = false;
    refresh();
    try {
      const job = await app.follow(({ seconds }) => { elapsed.textContent = clock(seconds); });
      // Someone who has moved on isn't pulled back. The header tells them it's ready.
      if (!page.isConnected) return;
      if (job.status !== 'done') throw new Error(job.problem);
      await app.openDraft(job);
    } catch (error) { if (page.isConnected) complain(error); }
    finally {
      progress.hidden = true;
      refresh();
    }
  }
  async function draft() {
    if (!brief.goal.trim()) {
      goal.focus();
      return complain(new Error('Describe the job first. One sentence is enough.'));
    }
    try {
      if (await app.launch('design', { brief }, { title: 'Draft a team with Copilot?', detail: 'This sends your goal and notes to GitHub Copilot. It takes up to 2 calls, and each may use credits.' })) await follow();
    } catch (error) { complain(error); }
  }
  const refresh = () => keepFocus(page, () => {
    const none = app.demo || app.ai.runtime === 'none';
    slot.replaceChildren(app.demo ? el('p', { class: 'note' }, 'This is the online example, so it can’t run AI. For your own jobs, ', link('get Swarm Studio', project), '. It’s free and runs on your computer.') : aiChoice(app, refresh));
    if (app.demo) return actions.replaceChildren(button('Try the finished example', () => { location.hash = '#/run/sample'; }, { class: 'primary' }), button('Look at the team builder', () => app.openTeam(blank(), brief)));
    actions.replaceChildren(...none ? [] : [button('Draft a team for me', draft, { class: 'primary', disabled: !progress.hidden })],
      button(none ? 'Build a team' : 'Build it myself', () => app.openTeam(blank(), brief), { class: none ? 'primary' : '' }));
  });

  const { job } = app, ready = job?.kind === 'design' && job.status === 'done' && job.id !== app.seenJob;
  page.append(...[
    el('header', { class: 'lead' }, el('h1', { tabIndex: -1 }, 'Does this job need a team, or just one agent?'),
      el('p', null, 'Describe the job. A team of AI specialists and a single agent both work on it from the same notes. You pick the better result before you find out who wrote it.'),
      el('p', { class: 'small-only' }, el('a', { href: '#/run/sample' }, 'New here? Try a finished example first.'))),
    ready && el('p', { class: 'note good' }, 'The team you asked for is ready. ', button('Open it', () => app.openDraft(job), { class: 'link' })),
    el('div', { class: 'split-page' },
      el('section', { class: 'panel', 'aria-label': 'Describe the job' },
        field('What do you need?', goal), field('What should they know?', notes, 'One fact per line. Leave out anything you wouldn’t share with the AI you choose.'), actions, progress, slot),
      el('aside', null, el('a', { class: 'tour', href: '#/run/sample' },
        el('span', { class: 'sheets', 'aria-hidden': 'true' }, el('i', null, '1'), el('i', null, '2')),
        el('strong', null, 'Try a finished example'),
        el('span', null, 'Two results for a small print studio. Pick one, then see who wrote it. Written by hand, so no AI or setup is needed.')),
      app.state?.teams.length ? recent(app) : null)),
    el('section', { class: 'templates' }, el('h2', null, 'Or start from a template'), el('div', { class: 'cards' }, templates.map(t => card(app, t))))
  ].filter(Boolean));
  refresh();
  app.onAi = refresh;
  if (job?.kind === 'design' && job.status === 'working') follow();
  return page;
}

// Using a template again opens the same team, so its lessons and record keep growing.
function card(app, template) {
  const mine = app.state?.teams.find(team => team.name === template.team.name);
  // Checked on click, because the goal may have been typed after the page was drawn.
  const open = () => {
    const { goal, notes } = app.brief;
    // The example of a template that was only looked at isn't the user's own job.
    const own = !!goal.trim() && !templates.some(t => t.brief.goal === goal && t.brief.notes === notes);
    return app.openTeam(mine ?? template.team, own ? app.brief : template.brief, { id: mine?.id });
  };
  return button([el('strong', null, template.use), el('span', null, template.team.roles.map(r => r.name).join(', ')), mine && el('span', { class: 'yours' }, 'Opens your saved team, version ' + mine.version)], open, { class: 'card' });
}

function recent(app) {
  return el('section', { class: 'recent' }, el('h2', null, 'Your teams'), el('ul', { class: 'plain' }, app.state.teams.slice(0, 3).map(team => el('li', null,
    button(team.name, () => app.openTeam(team, app.brief, { id: team.id }), { class: 'link' }),
    el('span', null, team.record.total ? plural(team.record.total, 'comparison') + '. ' + team.record.verdict.text : 'No comparisons yet.')))),
  el('a', { href: '#/record' }, 'All teams and results'));
}

export const blank = () => ({ name: '', mode: 'parallel', form: 'answer', roles: [{ name: '', task: '' }, { name: '', task: '' }], finish: '', criteria: ['', ''], required: '', retry: true, refine: true, lessons: [] });
