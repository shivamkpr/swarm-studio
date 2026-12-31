import { lines, standards, withoutNotes, wordCount } from '../lib/spec.js';
import { teamMap } from './map.js';
import { api, ask, button, choices, clock, complain, download, el, field, fileName, link, plural, project, prose, say, when } from './ui.js';

const sideName = { team: 'The team', solo: 'One agent' };
const heading = {
  team: 'You chose the team’s result', solo: 'You chose the single agent’s result', tie: 'You called it a tie',
  neither: 'Neither result was good enough', use: 'You’d use this result', reject: 'You wouldn’t use this result'
};
const grade = { 1: 'Yes', 0.5: 'Partly', 0: 'No' };
const title = (text, note) => el('header', { class: 'lead small' }, el('h1', { tabIndex: -1 }, text), note && el('p', null, note));

const busy = { both: 'Both are working on it', team: 'Your team is working on it', solo: 'One agent is working on it' };
export function progressView(app, job) {
  const map = el('div'), status = el('p', { class: 'estimate' });
  const stop = button('Stop', async () => { stop.disabled = true; await app.stop(); }, { class: 'danger' });
  const update = now => {
    map.replaceChildren(teamMap({ team: now.team, who: now.who, steps: now.steps }));
    status.textContent = clock(now.seconds) + ' so far. ' + plural(now.used, 'call') + ' of at most ' + now.most + '.';
  };
  update(job);
  return { page: el('div', null, title(busy[job.who], 'You can leave this page. The run carries on until it finishes or you stop it.'),
    el('div', { class: 'panel wide' }, map, el('div', { class: 'row' }, status, stop))), update };
}

function background(run) {
  const notes = lines(run.brief.notes);
  return el('details', { class: 'background' }, el('summary', null, 'The job and ' + plural(notes.length, 'note')), el('p', null, run.brief.goal),
    el('ol', { class: 'notes' }, notes.map(n => el('li', null, n))));
}

const written = text => [prose(text), el('p', { class: 'hint' }, plural(wordCount(text), 'word'))];

// Before the choice this holds only what the rules found. The AI's opinion joins it afterwards, so it can't sway anyone.
function flagList(flags, unbacked) {
  const all = flags.map(f => ({ ...f }));
  for (const { sentence, part } of unbacked ?? []) {
    // Long sentences are listed cut short. A gap such as "[date]" is listed alone, and isn't the sentence it stands in.
    const same = all.find(f => { const listed = withoutNotes(f.sentence); return listed.endsWith('…') ? sentence.startsWith(listed.slice(0, -1)) : sentence === listed; });
    if (!same) all.push({ sentence, why: 'The AI didn’t find ' + (part === sentence ? 'this' : '“' + part + '”') + ' in your notes.' });
    // One sentence can have two problems, but the same one isn't said twice.
    else if (part !== sentence && !same.why.includes('“' + part)) same.why += ' The AI didn’t find “' + part + '” in your notes.';
  }
  return all.length > 0 && el('div', { class: 'flags' }, el('strong', null, 'Worth checking'), el('span', { class: 'fine' }, unbacked?.length
    ? 'Simple rules found some of these, and the rest is the AI’s opinion. Some may be right, and some mistakes won’t show up.'
    : 'Found by simple rules, not by AI. A number listed here may be a correct sum or a new suggestion, and most mistakes won’t show up at all.'),
  el('ul', null, all.map(f => el('li', null, el('q', null, f.sentence), ' ', f.why))));
}

function scoreGrid(criteria, label, scores) {
  return el('div', { class: 'grades' }, el('strong', null, 'Does it pass your checks?'), criteria.map((text, i) =>
    choices('score-' + label + '-' + i, text, Object.entries(grade).sort((a, b) => b[0] - a[0]).map(([value, name]) => ({ value, label: name })), null, value => { scores[i] = Number(value); }, { class: 'choices grade' })));
}

export function judgeView(app, run) {
  const both = run.blind;
  const results = both ? run.results : Object.values(run.entries).map(({ text, flags }) => ({ text, flags }));
  const scores = results.map(() => run.team.criteria.map(() => null));
  let choice = null;
  const reason = el('textarea', { rows: 2, maxLength: 240 });
  const go = button(both ? 'Show me who wrote it' : 'Save my decision', async () => {
    if (!choice) {
      go.closest('.decide').querySelector('input[type="radio"]').focus();
      return complain(new Error(both ? 'Pick one of the four answers first.' : 'Say whether you’d use it first.'));
    }
    go.disabled = true;
    try {
      const judged = run.id === 'sample' ? app.judgeSample({ choice, scores, reason: reason.value }) : await api('POST', 'runs/' + run.id + '/judge', { choice, scores, reason: reason.value });
      await app.showRun(judged, true);
    } catch (error) {
      go.disabled = false;
      complain(error);
    }
  }, { class: 'primary' });
  const options = both
    ? [{ value: '1', label: 'Result 1' }, { value: '2', label: 'Result 2' }, { value: 'tie', label: 'No real difference' }, { value: 'neither', label: 'Neither is good enough' }]
    : [{ value: 'use', label: 'Yes, I’d use it' }, { value: 'reject', label: 'No' }];
  const missing = !both && run.compare && Object.keys(run.problems).filter(k => sideName[k]);
  return el('div', null,
    title(both ? 'Which result is better?' : 'Is this good enough to use?', both
      ? 'A team wrote one of these and a single agent wrote the other. Their order is random. Judge the text alone.'
      : 'Decide before you see the AI’s own check, so it doesn’t sway you.'),
    run.id === 'sample' && el('p', { class: 'note' }, 'This example was written by hand. No AI ran, and nothing you choose here is saved.'),
    missing?.length > 0 && el('p', { class: 'note bad' }, sideName[missing[0]] + ' didn’t finish, so there’s nothing to compare. ' + run.problems[missing[0]]),
    background(run),
    el('div', { class: both ? 'sheets-row' : 'sheets-row single' }, results.map((r, i) => el('article', { class: 'sheet', 'aria-label': both ? 'Result ' + (i + 1) : 'Result' },
      both && el('span', { class: 'numeral', 'aria-hidden': 'true' }, String(i + 1)), written(r.text), flagList(r.flags), scoreGrid(run.team.criteria, i, scores[i])))),
    el('div', { class: 'panel wide decide' }, choices('choice', both ? 'Which one would you use?' : 'Would you use it?', options, null, value => { choice = value; }),
      field('What made the difference?', reason, 'Optional. You can turn this into a lesson for later runs.'),
      el('div', { class: 'row' }, go, both && el('span', { class: 'hint' }, 'You can’t change your choice after this.'))));
}

const seconds = ms => clock(ms / 1000);
function costTable(run, sides) {
  const use = side => run.entries[side].usage;
  const tokens = sides.every(s => use(s).tokens);
  const rows = [
    ['AI calls', s => use(s).calls], ['AI working time', s => seconds(use(s).ms)],
    tokens ? ['Tokens read and written', s => (use(s).tokens.in + use(s).tokens.out).toLocaleString()]
      : ['Characters read and written', s => (use(s).sent + use(s).received).toLocaleString()]
  ];
  return el('table', null, el('caption', null, 'What it took' + (run.id === 'sample' ? ' (made-up figures)' : '')),
    el('thead', null, el('tr', null, el('td'), sides.map(s => el('th', { scope: 'col' }, sideName[s])))),
    el('tbody', null, rows.map(([name, value]) => el('tr', null, el('th', { scope: 'row' }, name), sides.map(s => el('td', null, String(value(s))))))));
}

function missedBy(team, checks) {
  const missed = standards(team).filter((_, i) => checks[i]?.met === false);
  return missed.length ? 'Missed: ' + missed.join('; ') : '';
}

// Why the first version was sent back.
const faults = (team, { checks, unbacked, named }) => [missedBy(team, checks), unbacked?.length && 'Not in your notes: ' + unbacked.map(u => '“' + u.part + '”').join(' '),
  named && 'It mentioned “' + named + '”, which gave away who wrote it.'].filter(Boolean).map(text => el('p', { class: 'hint' }, text));

function checkTable(run, side) {
  const { checks, unbacked, skipped } = run.entries[side], yours = run.judged.scores[side] ?? [];
  if (!checks && !unbacked && yours.every(n => n === null || n === undefined)) return null;
  return el('table', { class: 'checks' }, el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Check'), el('th', { scope: 'col' }, 'You'), el('th', { scope: 'col' }, 'AI'))),
    el('tbody', null, run.team.criteria.map((text, i) => {
      const mine = yours[i] ?? null, theirs = checks?.[i];
      const clash = mine !== null && theirs && (mine === 1) !== theirs.met;
      return el('tr', { class: clash ? 'clash' : '' }, el('th', { scope: 'row' }, text, clash && theirs.why && el('span', { class: 'hint' }, 'You disagree. The AI said: ' + theirs.why)),
        el('td', null, mine === null ? '–' : grade[mine]), el('td', null, theirs ? (theirs.met ? 'Yes' : 'No') : '–'));
    }), checks && run.team.lessons.map(({ text }, i) => {
      const mark = checks[run.team.criteria.length + i];
      return mark && el('tr', null, el('th', { scope: 'row' }, 'Lesson: ' + text, !mark.met && mark.why && el('span', { class: 'hint' }, 'The AI said: ' + mark.why)), el('td', null, '–'), el('td', null, mark.met ? 'Yes' : 'No'));
    }), unbacked && el('tr', null, el('th', { scope: 'row' }, run.team.form === 'message' ? 'Says only what your notes say' : 'Takes its facts from your notes'), el('td', null, '–'), el('td', null, unbacked.length ? 'No' : skipped ? '–' : 'Yes'))));
}

const kindName = { plan: 'Plan', work: 'Draft', write: 'First version', check: 'AI check', facts: 'Fact check', revise: 'Revision' };
export function traceList(run) {
  if (!run.trace?.length) return null;
  return el('details', { class: 'trace' }, el('summary', null, 'How it was made'), ['team', 'solo'].map(side => {
    const steps = run.trace.filter(s => s.side === side);
    return steps.length > 0 && el('section', null, el('h3', null, sideName[side]), steps.map(s => el('details', null,
      el('summary', null, s.name + ' · ' + kindName[s.kind] + (s.state === 'done' ? '' : ' · didn’t finish') + (s.calls > 1 ? ' · asked twice' : '')),
      s.problem && el('p', { class: 'note bad' }, s.problem), s.warnings.map(w => el('p', { class: 'note' }, w)),
      s.output ? prose(s.output) : s.rejected ? [el('p', { class: 'hint' }, 'The reply that couldn’t be used:'), el('pre', null, s.rejected)] : null)));
  }));
}

function version(run, side, text, label) {
  const sources = lines(run.brief.notes).map((n, i) => '[' + (i + 1) + '] ' + n).join('\n'), plain = withoutNotes(text);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      say(plain === text ? 'Copied.' : 'Copied, without the note numbers.');
    } catch { complain(new Error('Copying is blocked in this browser. Use Download instead.')); }
  };
  const file = sources ? 'Download with notes' : 'Download';
  return el('div', { class: 'row' }, button('Copy', copy, { 'aria-label': 'Copy ' + label }),
    button(file, () => download(fileName(run.team.name + '-' + side) + '.txt', run.brief.goal + '\n\n' + text + (sources ? '\n\nNotes\n' + sources : '') + '\n'), { 'aria-label': file + ': ' + label }));
}

export function revealView(app, run, fresh) {
  const { judged } = run;
  // Same order as when the choice was made, so nothing swaps sides.
  const sides = run.order.filter(s => run.entries[s]);
  const both = sides.length === 2, sample = run.id === 'sample';
  const chosen = sides.includes(judged.choice) ? judged.choice : null;
  const use = side => run.entries[side].usage;
  const cost = both ? 'The team made ' + plural(use('team').calls, 'AI call') + '. One agent made ' + use('solo').calls + '.' : null;
  const leaked = both && !judged.blind && sides.find(s => run.entries[s].reveals);

  const sheet = side => {
    const entry = run.entries[side];
    return el('article', { class: 'sheet ' + side + (chosen === side ? ' chosen' : ''), 'aria-label': sideName[side] },
      both && el('p', { class: 'hint' }, 'Result ' + (sides.indexOf(side) + 1) + ' was written by'),
      el('p', { class: 'stamp' }, sideName[side], chosen === side && el('span', null, 'Your choice')),
      written(entry.text), flagList(entry.flags, entry.unbacked), entry.warnings.map(w => el('p', { class: 'note' }, w)),
      entry.before && el('details', null, el('summary', null, 'First version, before the AI check'), faults(run.team, entry.before), prose(entry.before.text)),
      checkTable(run, side), version(run, side, entry.text, sideName[side] + ' result'));
  };
  return el('div', { class: fresh ? 'fresh' : '' },
    title(heading[judged.choice], cost),
    leaked && el('p', { class: 'note' }, 'This one wasn’t fully blind: a result mentioned “' + run.entries[leaked].reveals + '”. It won’t count towards the team’s record.'),
    background(run), el('div', { class: both ? 'sheets-row' : 'sheets-row single' }, sides.map(sheet)),
    el('div', { class: 'after' }, costTable(run, sides), sample ? tryIt(app, run) : [change(app, run, chosen ?? sides[0], sides), teach(app, run)]),
    run.revisions.length > 0 && el('section', { class: 'revisions' }, el('h2', null, 'Changes you asked for'), run.revisions.map((r, i) => el('article', { class: 'sheet ' + r.side },
      el('p', { class: 'stamp' }, sideName[r.side] + ', version ' + (run.revisions.slice(0, i + 1).filter(x => x.side === r.side).length + 1)), el('p', { class: 'hint' }, 'You asked: ' + r.request),
      written(r.text), flagList(r.flags, r.unbacked), r.warnings.map(w => el('p', { class: 'note' }, w)), r.asked?.met === false && el('p', { class: 'note' }, 'The AI check thinks this misses part of what you asked for. ' + r.asked.why),
      r.checks && el('p', { class: 'hint' }, 'AI check: ' + (r.asked?.met ? 'it does what you asked, and ' : '') + r.checks.filter(c => c.met).length + ' of ' + r.checks.length + ' checks met. ' + missedBy(run.team, r.checks)), version(run, r.side, r.text, 'version ' + (i + 2))))),
    traceList(run), !sample && again(app, run));
}

function tryIt(app, run) {
  if (app.demo) return el('section', { class: 'panel' }, el('h2', null, 'Now try it on your own job'),
    el('p', null, 'Swarm Studio is free and runs on your computer. With a real team you can ask for changes, keep lessons, and build a record of whether the team earns its extra cost.'),
    el('div', { class: 'row' }, link('Get Swarm Studio', project, { class: 'primary' }), button('Look at this team', () => app.openTeam(run.team, run.brief))));
  return el('section', { class: 'panel' }, el('h2', null, 'Now try it on something real'),
    el('p', null, 'With a real team you can ask for changes, keep lessons, and build a record of whether the team earns its extra cost.'),
    el('div', { class: 'row' }, button('Open this team', () => app.openTeam(run.team, run.brief), { class: 'primary' }), el('a', { href: '#/' }, 'Describe my own job')));
}

function change(app, run, side, sides) {
  const text = el('textarea', { rows: 3, maxLength: 480, placeholder: 'Make it shorter, and name a price.' });
  const elapsed = el('span', { 'aria-hidden': 'true' });
  const progress = el('p', { class: 'progress', hidden: true }, el('span', { role: 'status' }, 'Working on it…'), elapsed, button('Stop', () => app.stop(), { class: 'link' }));
  const which = sides.length > 1 && field('Which result?', el('select', { onchange: e => { side = e.target.value; } }, sides.map(s => el('option', { value: s, selected: s === side }, sideName[s]))));
  const go = button('Ask for this change', async () => {
    if (!text.value.trim()) return complain(new Error('Say what should change first.'));
    go.disabled = true;
    try {
      const started = await app.launch('runs/' + run.id + '/revise', { side, request: text.value }, {
        runtime: run.runtime, title: 'Send this change to Copilot?', detail: 'This sends the result, your goal, notes and request to GitHub Copilot. It takes up to 6 calls, and each may use credits.'
      });
      if (!started) return;
      progress.hidden = false;
      const job = await app.follow(now => { elapsed.textContent = clock(now.seconds); });
      // Leave people alone if they've moved to another page. The header says when it's ready.
      if (!go.isConnected) return;
      app.seen(job);
      // A change that was finished before Stop is still worth showing.
      if (!job.result) throw new Error(job.problem);
      await app.showRun(await api('GET', 'runs/' + run.id));
      document.querySelector('.revisions .sheet:last-child')?.scrollIntoView({ block: 'center' });
    } catch (error) { if (go.isConnected) complain(error); }
    finally {
      go.disabled = false;
      progress.hidden = true;
    }
  });
  return el('section', { class: 'panel' }, el('h2', null, 'Ask for a change'), field('What should be different?', text, 'The original stays, so you can compare.'), which, el('div', { class: 'row' }, go), progress);
}

function teach(app, run) {
  const { team, judged } = run;
  const saved = app.state.teams.find(t => t.id === team.id);
  const weak = team.criteria.find((_, i) => (judged.scores.team ?? judged.scores.solo)?.[i] === 0);
  const text = el('textarea', { rows: 3, maxLength: 240, placeholder: 'Always say when to stop.', value: weak ? 'Always meet this check: ' + weak : '' });
  const go = button('Keep this lesson', async () => {
    if (!text.value.trim()) return complain(new Error('Write the lesson first. One instruction is enough.'));
    try {
      const updated = await api('POST', 'teams/' + team.id + '/lessons', { text: text.value, run: run.id });
      app.syncDraft(updated);
      await app.refresh();
      say('“' + updated.name + '” is now version ' + updated.version + ' and will follow this from the next run.');
      text.value = '';
    } catch (error) { complain(error); }
  });
  return el('section', { class: 'panel' }, el('h2', null, 'Teach it for next time'), saved
    ? [judged.reason && el('p', { class: 'hint said' }, 'You wrote: “' + judged.reason + '” To make it a habit, write it as an instruction.'),
      field('What should it do from now on?', text, 'The team and the single agent both get this, so a comparison stays fair. You can remove it later.'), el('div', { class: 'row' }, go)]
    : el('p', null, 'This team has been deleted, so it can’t keep new lessons.'));
}

function again(app, run) {
  const saved = app.state.teams.find(t => t.id === run.team.id);
  return el('div', { class: 'row end' }, button('Run it again', () => app.openTeam(saved ?? run.team, run.brief, { id: saved?.id })),
    button('Same team, new job', () => app.openTeam(saved ?? run.team, { goal: '', notes: '' }, { id: saved?.id })), el('a', { href: '#/record' }, 'See the record'));
}

const ended = { failed: 'The run didn’t finish', stopped: 'The run was stopped', interrupted: 'The run was cut short' };
export function unfinishedView(app, run) {
  const why = run.status === 'interrupted' ? 'Swarm Studio closed before this run finished. Its results weren’t saved.' : [...new Set(Object.values(run.problems))].join(' ');
  return el('div', null, title(ended[run.status], why), background(run), traceList(run) ?? el('p', { class: 'hint' }, 'Nothing had finished yet.'),
    el('div', { class: 'row end' }, button('Edit and run again', () => {
      const saved = app.state.teams.find(t => t.id === run.team.id);
      app.openTeam(saved ?? run.team, run.brief, { id: saved?.id });
    }, { class: 'primary' }), button('Delete this run', async () => {
      if (!await ask({ title: 'Delete this run?', body: 'Its goal, notes and drafts are removed from this computer.', yes: 'Delete', danger: true })) return;
      try {
        await api('DELETE', 'runs/' + run.id);
        app.forgetBrief(run.brief);
        await app.refresh();
        location.hash = '#/record';
      } catch (error) { complain(error); }
    })));
}
export { when };
