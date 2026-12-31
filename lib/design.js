// Turns a plain-language goal into an editable team. Nothing runs until the user says so.
import { caller, json } from './engine.js';
import { max, validateTeam } from './spec.js';
import * as prompts from './prompts.js';

const clip = (value, limit) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '').slice(0, limit).trim();
const items = value => Array.isArray(value) ? value : [];

export function readDesign(raw) {
  const roles = items(raw.roles).slice(0, max.roles).map(r => ({ name: clip(r?.name, 42), task: clip(r?.task, 480) }));
  if (roles.length < 2) throw new Error('Suggest 2 to 4 specialists.');
  return {
    team: validateTeam({
      name: clip(raw.name, 56), mode: raw.pattern, form: prompts.kinds.message.includes(clip(raw.kind, 42).toLowerCase()) ? 'message' : 'answer', roles, finish: clip(raw.deliverable, 480),
      criteria: items(raw.criteria).slice(0, max.criteria).map(c => clip(c, 140)).filter(Boolean)
    }),
    advice: { oneAgent: raw.one_agent_enough === true, reason: clip(raw.reason, 300) }
  };
}

export async function draftTeam(brief, { runtime, signal, onStep }) {
  const { ask } = caller({ runtime, signal, onStep, tries: 2, most: 2 });
  return ask({ side: 'design', name: 'Team designer', kind: 'plan' }, prompts.design(brief), text => ({ value: readDesign(json(text)), shown: text }));
}
