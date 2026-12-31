import { budget, forms, lines, max, patterns, validateBrief, validateTeam } from '../lib/spec.js';
import { templates } from '../lib/templates.js';
import { aiChoice } from './start.js';
import { teamMap } from './map.js';
import { api, button, choices, complain, download, el, field, fileName, keepFocus, link, plural, project, say } from './ui.js';

const runMinutes = { ollama: 30, copilot: 10 };
const runName = { both: 'Run both', team: 'Run the team', solo: 'Run one agent' };
const runTitle = { both: 'Run the team and one agent?', team: 'Run this team?', solo: 'Run one agent?' };

export function buildView(app) {
  const { draft, brief } = app;
  const { team } = draft;
  const form = el('form', { class: 'build-form', autocomplete: 'off', onsubmit: e => e.preventDefault() });
  const desk = el('aside', { class: 'panel desk' });
  const changed = () => {
    draft.dirty = true;
    app.keep();
    drawDesk();
  };
  const input = (object, key, props) => el(props.rows ? 'textarea' : 'input', { ...props, value: object[key], oninput: e => {
    object[key] = e.target.value;
    e.target.removeAttribute('aria-invalid');
    changed();
  } });

  const noteCount = el('span', { class: 'count' });
  let starting = false;
  // It stays while the goal or the notes are still the example's. Made-up notes next to someone's own goal need it most.
  const madeUp = el('p', { class: 'note' }, 'This is a made-up example.' + (app.demo ? '' : ' Run it as it is, or replace the details with your own.'));
  const roleList = el('div'), checkList = el('div'), patternHint = el('p', { class: 'hint' }), formHint = el('p', { class: 'hint' });

  function drawRoles(focus) {
    roleList.replaceChildren(...team.roles.map((role, i) => {
      const name = input(role, 'name', { maxLength: 42, 'aria-label': 'Name of specialist ' + (i + 1), placeholder: 'Name, such as Skeptic', required: true });
      const task = input(role, 'task', { rows: 2, maxLength: 480, 'aria-label': 'Assignment for specialist ' + (i + 1), placeholder: 'One clear job that nobody else has', required: true });
      const move = to => { team.roles.splice(to, 0, ...team.roles.splice(i, 1)); drawRoles(to); changed(); };
      return el('div', { class: 'role', role: 'group', 'aria-label': 'Specialist ' + (i + 1) }, name, el('div', { class: 'tools' },
        button('↑', () => move(i - 1), { class: 'quiet', disabled: i === 0, 'aria-label': 'Move ' + (role.name || 'specialist ' + (i + 1)) + ' up' }),
        button('Remove', () => { team.roles.splice(i, 1); drawRoles(Math.max(0, i - 1)); changed(); }, { class: 'quiet', disabled: team.roles.length === 1, 'aria-label': 'Remove ' + (role.name || 'specialist ' + (i + 1)) })), task);
    }), button('Add a specialist', () => { team.roles.push({ name: '', task: '' }); drawRoles(team.roles.length - 1); changed(); }, { class: 'link', disabled: team.roles.length >= max.roles }));
    if (focus !== undefined) roleList.querySelectorAll('.role input')[focus]?.focus();
  }
  function drawChecks(focus) {
    checkList.replaceChildren(...team.criteria.map((text, i) => el('div', { class: 'check-row' },
      // A text area, so a long check can be read in full. It still holds one line.
      el('textarea', { rows: 1, value: text, maxLength: 140, required: true, 'aria-label': 'Check ' + (i + 1), placeholder: 'Something you can judge by reading, such as “Names one price”',
        oninput: e => { if (/\n/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*\n\s*/g, ' '); team.criteria[i] = e.target.value; e.target.removeAttribute('aria-invalid'); changed(); } }),
      button('Remove', () => { team.criteria.splice(i, 1); drawChecks(Math.max(0, i - 1)); changed(); }, { class: 'quiet', disabled: team.criteria.length === 1, 'aria-label': 'Remove check ' + (i + 1) }))),
    button('Add a check', () => { team.criteria.push(''); drawChecks(team.criteria.length - 1); changed(); }, { class: 'link', disabled: team.criteria.length >= max.criteria }));
    if (focus !== undefined) checkList.querySelectorAll('textarea')[focus]?.focus();
  }
  const setPattern = mode => { team.mode = mode; patternHint.textContent = patterns[mode].hint; changed(); };
  const setForm = kind => { team.form = kind; formHint.textContent = forms[kind].hint; changed(); };
  const toggle = (key, label, hint) => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: team[key], onchange: e => { team[key] = e.target.checked; changed(); } }),
    el('span', null, el('strong', null, label), el('span', { class: 'hint' }, hint)));

  // Runs the same rules as the server, then points at the first empty field.
  function ready() {
    try {
      const clean = { team: validateTeam(team), brief: validateBrief(brief) };
      return clean;
    } catch (error) {
      const empty = [...form.querySelectorAll('[required]')].filter(node => !node.value.trim());
      empty.forEach(node => node.setAttribute('aria-invalid', 'true'));
      empty[0]?.closest('details')?.setAttribute('open', '');
      empty[0]?.focus();
      complain(empty.length ? new Error(plural(empty.length, 'field') + ' still ' + (empty.length === 1 ? 'needs' : 'need') + ' an answer.') : error);
      return null;
    }
  }

  const saved = ({ id, version, name }) => {
    Object.assign(draft, { id, version, dirty: false });
    team.name = name;
    app.keep();
  };
  const mine = (clean, force) => ({ ...clean, id: draft.id, version: draft.version, force });

  async function run() {
    const clean = !starting && ready();
    if (!clean) return;
    const { usual, most } = budget(clean.team, app.who, clean.brief.notes);
    starting = true;
    drawDesk();
    try {
      const started = await app.settle(force => app.launch('run', { team: mine(clean.team, force), brief: clean.brief, who: app.who }, {
        title: runTitle[app.who],
        detail: ['This sends your goal, notes and every draft to GitHub Copilot, using the account your CLI is signed in to.', 'It usually takes ' + usual + ' calls and never more than ' + most + '. Each may use credits. Nothing is published or sent to anyone else.']
      }));
      if (!started) return;
      saved(started.team);
      location.hash = '#/run/' + started.job.run;
    } catch (error) { complain(error); }
    finally {
      starting = false;
      drawDesk();
    }
  }
  async function rehearse() {
    const clean = ready();
    if (!clean) return;
    try {
      const { steps } = await api('POST', 'rehearse', clean);
      const result = el('section', { class: 'rehearsal' }, el('h3', { tabIndex: -1 }, 'Who gets what'),
        el('p', { class: 'hint' }, 'This checks the plan. No AI ran, so there is no answer to judge.'),
        el('ol', null, steps.map(s => el('li', null, el('strong', null, s.name), el('span', null, 'Gets ' + s.gets + '.'), el('span', null, s.does)))));
      desk.querySelector('.rehearsal')?.remove();
      desk.append(result);
      result.firstChild.focus();
    } catch (error) { complain(error); }
  }
  async function save(asNew) {
    try {
      const clean = validateTeam(team);
      const result = await app.settle(force => api('POST', 'teams', asNew ? clean : mine(clean, force)));
      if (!result) return;
      saved(result);
      await app.refresh();
      app.route();
      say('Saved “' + result.name + '” as version ' + result.version + '. Your goal and notes stay out of the team, so you can reuse it.');
    } catch (error) { complain(error); }
  }

  function drawDesk() {
    madeUp.hidden = !templates.some(t => t.brief.goal === brief.goal || t.brief.notes === brief.notes);
    noteCount.textContent = lines(brief.notes).length ? plural(lines(brief.notes).length, 'note') : 'optional';
    const { usual, most } = budget(team, app.who, brief.notes);
    const ai = app.demo ? 'none' : app.ai.runtime;
    keepFocus(desk, () => desk.replaceChildren(...[
      el('h2', null, 'The run'), teamMap({ team, who: ai === 'none' ? 'team' : app.who }),
      app.demo ? el('p', { class: 'note' }, 'The online example can’t run teams. To use this one, export it and ', link('get Swarm Studio', project), '.') : aiChoice(app, drawDesk),
      ai !== 'none' && choices('who', 'Who should do it?', [
        { value: 'both', label: 'Both, so you can compare', note: 'You choose without knowing which is which.' },
        { value: 'team', label: 'Only the team' },
        { value: 'solo', label: 'Only one agent', note: 'It gets the same notes, assignments, checks and lessons.' }
      ], app.who, value => { app.who = value; app.keep(); drawDesk(); }),
      ai !== 'none' && el('p', { class: 'estimate' }, 'Usually ' + usual + ' calls, never more than ' + most + '. Stops after ' + runMinutes[ai] + ' minutes.' + (ai === 'copilot' ? ' Each call may use credits.' : '')),
      !app.demo && el('div', { class: 'row actions' }, ai === 'none' ? button('Rehearse', rehearse, { class: 'primary' }) : button(starting ? 'Starting…' : runName[app.who], run, { class: 'primary', disabled: starting }),
        button('Save team', () => save(false)), draft.id && button('Save as new', () => save(true), { class: 'quiet' }))
    ].filter(Boolean)));
  }

  drawRoles();
  drawChecks();
  patternHint.textContent = patterns[team.mode].hint;
  formHint.textContent = forms[team.form].hint;
  form.append(...[
    draft.advice && el('div', { class: 'advice' }, el('strong', null, draft.advice.oneAgent ? 'One agent is probably enough for this.' : 'A team looks worth trying here.'),
      el('p', null, draft.advice.reason), el('p', { class: 'hint' }, 'This is the AI’s guess from your goal. Run the comparison to find out.')),
    madeUp,
    el('section', null, el('h2', null, 'The job'),
      field('What do you need?', input(brief, 'goal', { rows: 2, maxLength: 640, required: true })),
      field(['What should they know? ', noteCount], input(brief, 'notes', { rows: 5, maxLength: 4500 }), 'One fact per line. Results cite these by number.')),
    el('section', null, el('h2', null, 'The team'), field('Team name', input(team, 'name', { maxLength: 56, required: true })),
      choices('pattern', 'How they work together', Object.entries(patterns).map(([value, { name }]) => ({ value, label: name })), team.mode, setPattern, { class: 'choices segmented' }),
      patternHint, el('h3', null, 'Specialists'), roleList),
    el('section', null, el('h2', null, 'What good looks like'),
      field('What should the editor deliver?', input(team, 'finish', { rows: 2, maxLength: 480, required: true })),
      choices('form', 'What kind of result is that?', Object.entries(forms).map(([value, { name }]) => ({ value, label: name })), team.form, setForm, { class: 'choices segmented' }), formHint,
      el('h3', null, 'Checks'), el('p', { class: 'hint' }, 'Write these before you see any result. The AI checks its draft against them, and so do you.'), checkList),
    team.lessons.length > 0 && lessonList(team, changed),
    el('details', null, el('summary', null, 'More settings'),
      toggle('refine', 'Check the draft and improve it once', 'A separate AI step marks each check, and the editor gets one chance to fix what’s missed. It also looks for anything your notes don’t say. In something to send that’s taken out, and in an answer it’s only pointed out.'),
      toggle('retry', 'Ask again if a reply is unusable', 'Each step can take one extra call.'),
      field('Phrase the result must include', input(team, 'required', { maxLength: 80 }), 'Optional.')),
    el('div', { class: 'row' }, button('Export team', () => {
      try { download(fileName(team.name) + '.team.json', JSON.stringify(validateTeam(team), null, 2)); } catch (error) { complain(error); }
    }))
  ].filter(Boolean));
  drawDesk();
  app.onAi = drawDesk;
  // On a phone the run panel sits below a long form, so the main action stays in reach.
  const quick = el('div', { class: 'mobile-run' }, button(app.demo || app.ai.runtime === 'none' ? 'Go to the run' : 'Check and run', () => desk.scrollIntoView({ behavior: 'smooth' }), { class: 'primary' }));
  return el('div', null, el('header', { class: 'lead small' }, el('h1', { tabIndex: -1 }, draft.id ? team.name : 'Build the team'),
    el('p', null, 'Give each specialist a different job, then say what a good result looks like.')), el('div', { class: 'split-page build' }, el('div', null, form, quick), desk));
}

function lessonList(team, changed) {
  const box = el('section', { class: 'lessons' });
  const draw = () => box.replaceChildren(el('h2', null, 'Lessons'), el('p', { class: 'hint' }, 'Every run follows these. Check any that came from an imported file.'),
    el('ul', { class: 'plain' }, team.lessons.map((lesson, i) => el('li', null, el('span', null, lesson.text),
      button('Remove', () => { team.lessons.splice(i, 1); changed(); draw(); }, { class: 'quiet', 'aria-label': 'Remove lesson ' + (i + 1) })))));
  draw();
  return box;
}
