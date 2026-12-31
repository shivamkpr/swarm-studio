// The picture of who works on what. During a run it lights up step by step.
import { el } from './ui.js';

const spoken = { waiting: 'waiting', working: 'working', retrying: 'trying again', done: 'done', failed: 'didn’t finish', stopped: 'stopped', skipped: 'not needed this time' };

export function teamMap({ team, who, steps }) {
  const compare = who === 'both';
  const stateOf = (side, name, picked) => {
    if (!steps) return null;
    const mine = steps.filter(s => s.side === side && s.name === name);
    if (mine.length) return (mine.find(s => ['working', 'retrying'].includes(s.state)) ?? mine.at(-1)).state;
    return picked && steps.some(s => s.side === side && s.kind === 'write') ? 'skipped' : 'waiting';
  };
  const node = (side, name, picked) => {
    const state = stateOf(side, name, picked);
    return el('span', { class: 'node ' + (state ?? ''), title: name }, el('span', { class: 'label' }, name), state && el('span', { class: 'sr' }, ', ' + spoken[state]));
  };
  const stage = nodes => el('li', { class: nodes.length > 1 ? 'stage split' : 'stage' }, nodes);
  const names = team.roles.map((r, i) => (typeof r === 'string' ? r : r.name.trim()) || 'Specialist ' + (i + 1));
  const people = names.map(name => node('team', name, team.mode === 'swarm'));

  const lane = (title, cls, stages) => el('div', { class: 'lane ' + cls }, el('span', { class: 'lane-name' }, title), el('ol', null, stages));
  return el('div', { class: 'map-box' }, el('div', { class: compare ? 'map versus' : 'map' },
    who !== 'solo' && lane(compare ? 'The team' : 'Your team', 'team', [
      team.mode === 'swarm' && stage([node('team', 'Coordinator')]),
      team.mode === 'relay' ? people.map(p => stage([p])) : stage(people),
      stage([node('team', 'Editor')]),
      team.refine && stage([node('team', 'Checker')])
    ]),
    who !== 'team' && lane('One agent', 'solo', [stage([node('solo', 'One agent')]), team.refine && stage([node('solo', 'Checker')])]),
    el('p', { class: 'you' }, el('strong', null, 'You'), compare ? ' pick the better result without knowing which is which' : ' decide whether to use the result')));
}
