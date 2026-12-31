import { readTeamFile, validateTeam } from '../lib/spec.js';
import { api, ask, button, complain, download, el, fileName, plural, say, when } from './ui.js';

const outcome = {
  team: 'You chose the team', solo: 'You chose one agent', tie: 'Tie', neither: 'Neither was good enough', use: 'You’d use it', reject: 'You wouldn’t use it'
};
const progress = { running: 'Running now', failed: 'Didn’t finish', stopped: 'Stopped', interrupted: 'Cut short' };
const status = run => run.choice ? outcome[run.choice] : progress[run.status] ?? 'Waiting for your choice';

function tally(record) {
  const squares = ['team', 'solo', 'tie', 'neither'].flatMap(kind => Array.from({ length: record[kind] }, () => el('i', { class: kind })));
  const words = [record.team && 'Team ' + record.team, record.solo && 'One agent ' + record.solo, record.tie && 'Tie ' + record.tie, record.neither && 'Neither ' + record.neither].filter(Boolean).join(', ');
  return el('div', { class: 'tally' }, el('span', { class: 'squares', 'aria-hidden': 'true' }, squares), el('span', null, words));
}
const percent = n => n === null ? '–' : Math.round(n * 100) + '%';

function teamCard(app, team) {
  const { record } = team;
  const times = n => n === null ? null : n.toFixed(1) + ' times the calls of one agent';
  return el('article', { class: 'panel team-card' }, el('h3', null, team.name, el('span', { class: 'hint' }, ' Version ' + team.version)),
    record.total ? [tally(record), el('p', null, el('strong', null, record.verdict.text)),
      record.verdict.alone && el('p', { class: 'hint' }, 'One agent also takes fewer calls. To use it on its own, open this team and choose “Only one agent”.'), record.basis && el('p', { class: 'hint' }, record.basis), record.calls !== null && el('p', { class: 'hint' }, 'On average the team used ' + times(record.calls) + '.')]
      : el('p', { class: 'hint' }, 'No comparisons yet.'),
    record.leftOut > 0 && el('p', { class: 'hint' }, plural(record.leftOut, 'comparison') + ' left out because the text gave away who wrote it.'),
    record.versions.length > 1 && el('table', null, el('caption', null, 'Is it improving?'),
      el('thead', null, el('tr', null, ['Version', 'Team chosen', 'Your score, team', 'Your score, one agent'].map(h => el('th', { scope: 'col' }, h)))),
      el('tbody', null, record.versions.map(v => el('tr', null, el('th', { scope: 'row' }, String(v.version)), el('td', null, v.team + ' of ' + v.total), el('td', null, percent(v.teamScore)), el('td', null, percent(v.soloScore)))))),
    el('div', { class: 'row' }, button('Open', () => app.openTeam(team, app.brief, { id: team.id }), { 'aria-label': 'Open ' + team.name }),
      button('Export', () => download(fileName(team.name) + '.team.json', JSON.stringify(validateTeam(team), null, 2)), { class: 'quiet', 'aria-label': 'Export ' + team.name }),
      button('Delete', async () => {
        if (!await ask({ title: 'Delete “' + team.name + '”?', body: 'Its lessons and record go too. Past runs stay in the list below.', yes: 'Delete team', danger: true })) return;
        try { await api('DELETE', 'teams/' + team.id); await app.refresh(); app.route(); } catch (error) { complain(error); }
      }, { class: 'quiet', 'aria-label': 'Delete ' + team.name })));
}

// Version 0.1 kept teams in this browser. They stay there until the user removes them.
const oldKey = 'swarm.teams.1';
function oldTeams(app) {
  let found = [];
  try { found = JSON.parse(localStorage.getItem(oldKey) ?? '[]').map(readTeamFile); } catch { return null; }
  if (!found.length) return null;
  return el('section', { class: 'note' }, el('strong', null, 'From the earlier version'), el('p', null, 'These teams are still stored in this browser. Open one and save it to move it here.'),
    el('div', { class: 'row' }, found.map(({ team, brief }) => button(team.name, () => app.openTeam(team, brief ?? app.brief))), button('Forget them', async () => {
      if (!await ask({ title: 'Forget these old teams?', body: 'Any you haven’t saved again will be lost.', yes: 'Forget them', danger: true })) return;
      localStorage.removeItem(oldKey);
      app.route();
    }, { class: 'quiet' })));
}

export function recordView(app) {
  const { teams, runs, home, damaged } = app.state;
  const file = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
    const [chosen] = file.files;
    file.value = '';
    if (!chosen) return;
    try {
      if (chosen.size > 64000) throw new Error('That file is too large to be a team.');
      const { team, brief } = readTeamFile(JSON.parse(await chosen.text()));
      if (!await app.openTeam(team, brief ?? app.brief, { unsaved: true })) return;
      say('Opened “' + team.name + '”. Save or run it to keep it.');
    } catch (error) { complain(error instanceof SyntaxError ? new Error('That isn’t a team file.') : error); }
  } });
  const clear = async () => {
    if (!await ask({ title: 'Delete every run?', body: 'All results, drafts and choices are removed from this computer, and so are the goal and notes you have open. Your teams and lessons stay.', yes: 'Delete every run', danger: true })) return;
    try { await api('DELETE', 'runs'); app.forgetBrief(); app.route(); } catch (error) { complain(error); }
  };
  return el('div', null, el('header', { class: 'lead small' }, el('h1', { tabIndex: -1 }, 'Is the team worth it?'),
    el('p', null, 'This counts only choices you made without knowing who wrote what. It’s your judgment on your jobs, not a general benchmark.')),
    damaged.length > 0 && el('p', { class: 'note bad' }, plural(damaged.length, 'saved file') + ' couldn’t be read and ' + (damaged.length === 1 ? 'was' : 'were') + ' skipped: ' + damaged.join(', ')),
    oldTeams(app),
    teams.length ? el('div', { class: 'team-cards' }, teams.map(t => teamCard(app, t))) : el('p', { class: 'empty' }, 'No teams yet. ', el('a', { href: '#/' }, 'Describe a job'), ' or ', el('a', { href: '#/run/sample' }, 'try the example'), '.'),
    el('div', { class: 'row' }, button('Import a team', () => file.click()), file),
    runs.length > 0 && el('section', { class: 'runs' }, el('h2', null, 'Past runs'), el('ul', { class: 'plain' }, runs.map(run => el('li', { class: run.choice || run.status !== 'done' ? '' : 'open' },
      el('a', { href: '#/run/' + run.id }, run.goal), el('span', { class: 'hint' }, when(run.at) + ' · ' + run.team.name + ' v' + run.team.version + ' · ' + status(run))))),
    el('div', { class: 'row' }, button('Delete every run', clear, { class: 'quiet' }))),
    el('p', { class: 'hint' }, 'Teams and runs are saved as files in ' + home + '. They aren’t encrypted, and runs include your notes.'));
}
