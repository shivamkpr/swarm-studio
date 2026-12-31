// Measures four parts of the app on invented examples.
//   npm run evaluate                       the "worth checking" rules. No AI is involved.
//   npm run evaluate -- --model=NAME       also a model in Ollama on this computer: how well it marks checks, how well it spots
//                                          what the notes don't say, and whether a fix leaves the rest of a text alone.
//                                          Add --only=checks, --only=facts or --only=fixes for one of them.
// evidence-cases.json has sentences from answers, message-cases.json from things to send. The AI that built the fact check
// wrote and labeled "Messages, unseen" and the sets "used for wording" itself, which is a weaker test. AI agents that never
// saw this code wrote and labeled everything else, check-cases.json included.
// The sets called "First" and "used for wording" shaped what they measure. The others were scored unseen. The rules then
// changed because of what they missed there, so today's numbers flatter the rules. The README has the unseen ones too.
// The wording that asks for a fix was chosen on the drafts in fix-cases.json, so its numbers flatter it as well.
import { readFile } from 'node:fs/promises';
import { claims, worthChecking } from '../lib/checks.js';
import { json, readFacts } from '../lib/engine.js';
import { check, facts, revise, takeOut } from '../lib/prompts.js';
import { connect } from '../lib/providers.js';
import { standards, validateTeam, withoutNotes } from '../lib/spec.js';
import { templates } from '../lib/templates.js';

const read = async name => JSON.parse(await readFile(new URL('./' + name, import.meta.url), 'utf8'));
const of = (list, test) => String(list.filter(test).length).padStart(3) + ' of ' + String(list.length).padEnd(3);
const args = process.argv.slice(2), option = name => args.find(a => a.startsWith('--' + name + '='))?.slice(name.length + 3);
const model = option('model'), only = option('only');
const details = (title, lines) => args.includes('--details') && console.log('\n' + title + '\n' + lines.map(l => '  - ' + l).join('\n'));

const labeled = async (name, form) => (await read(name)).map(group => ({ ...group, form }));
const groups = [...await labeled('evidence-cases.json', 'answer'), ...await labeled('message-cases.json', 'message')];
function table(rows) {
  console.log('Set'.padEnd(34) + 'Wrong, pointed at   Right, pointed at');
  for (const set of new Set(rows.map(r => r.set))) {
    const mine = rows.filter(r => r.set === set);
    console.log(set.padEnd(34) + of(mine.filter(r => !r.supported), r => r.kind) + '          ' + of(mine.filter(r => r.supported), r => r.kind));
  }
}

const kinds = [['Right number, wrong note', /^“[^”]+” is in note/], ['Note that doesn’t exist', /^Cites note/], ['Currency that isn’t in the notes', /^The “/], ['Wrong weekday', /^Going by/], ['Number that isn’t in the notes', /./]];
const said = r => r.text + (r.why ? '  (' + r.why + ')' : '');
if (!only || only === 'rules') {
  const rows = groups.flatMap(({ set, form, notes, cases }) => cases.map(([text, supported]) => {
    const [flag] = worthChecking(text, notes.join('\n'), '', form);
    return { set, text, supported, why: flag?.why, kind: flag && kinds.find(([, pattern]) => pattern.test(flag.why))[0] };
  }));
  console.log('The rules, on ' + rows.length + ' labeled sentences\n');
  table(rows);
  console.log('\n' + 'What it said'.padEnd(34) + 'The sentence was wrong');
  for (const [kind] of kinds) if (rows.some(r => r.kind === kind)) console.log(kind.padEnd(34) + of(rows.filter(r => r.kind === kind), r => !r.supported));
  details('Wrong, and not pointed at', rows.filter(r => !r.supported && !r.kind).map(said));
  details('Right, but pointed at', rows.filter(r => r.supported && r.kind).map(said));
}

const signal = new AbortController().signal, ai = model && await connect({ runtime: 'ollama', model }, { ollamaPort: Number(process.env.SWARM_OLLAMA_PORT ?? 11434) }, signal);
const each = (began, count) => Math.round((performance.now() - began) / 1000 / count) + ' seconds each';

if (model && (!only || only === 'checks')) {
  const marks = [], began = performance.now();
  for (const { goal, notes, criteria, results } of await read('check-cases.json')) for (const { text, met } of results) {
    let checks = [];
    try { checks = json((await ai.generate(check(criteria, { goal, notes: notes.join('\n') }, text), signal)).text).checks ?? []; } catch { /* Counted below as unanswered. */ }
    met.forEach((right, i) => { const mark = checks.find(c => Number(c?.n) === i + 1); marks.push({ check: criteria[i], right, said: mark?.met, why: mark?.why }); });
  }
  console.log('\n' + model + ' marking ' + marks.length + ' checks on ' + marks.length / 4 + ' results, ' + each(began, marks.length / 4) + '\n');
  console.log('Agreed with the label'.padEnd(34) + of(marks, m => m.said === m.right));
  console.log('Met, but marked as missed'.padEnd(34) + of(marks.filter(m => m.right), m => m.said === false));
  console.log('Missed, but marked as met'.padEnd(34) + of(marks.filter(m => !m.right), m => m.said === true));
  details('Where they differ', marks.filter(m => m.said !== m.right).map(m => (m.right ? 'met: ' : 'missed: ') + m.check + '  (' + (m.why ?? 'no answer') + ')'));
}

if (model && (!only || only === 'facts')) {
  const rows = [], began = performance.now();
  let silent = 0;
  for (const { set, form, goal = 'Write a short update from these notes.', notes, cases } of groups) {
    const list = cases.map(([text]) => withoutNotes(text)), ask = facts({ form, lessons: [] }, { goal, notes: notes.join('\n') }, list);
    let answer = null;
    try { answer = readFacts(list)((await ai.generate(ask, signal)).text); } catch { silent++; }
    const why = answer?.shown.split('\n');
    // Note numbers are taken out first, so a true sentence that cites the wrong note counts as right here.
    cases.forEach(([text, supported, citesWrongly], i) => rows.push({ set, text, supported: supported || !!citesWrongly, citesWrongly, kind: answer?.value.some(v => v.sentence === list[i]),
      rule: worthChecking(text, notes.join('\n'), '', form).length > 0, why: why?.[i].slice(0, why[i].indexOf(':')) }));
  }
  console.log('\n' + model + ' looking for what the notes don’t say, in ' + groups.length + ' groups of sentences, ' + each(began, groups.length) + (silent ? ', ' + silent + ' without a usable answer' : '') + '\n');
  table(rows);
  console.log('\nTogether with the rules, which is what the app shows. Here a sentence that cites the wrong note counts as wrong.\n');
  table(rows.map(r => ({ ...r, supported: r.supported && !r.citesWrongly, kind: r.kind || r.rule })));
  details('Wrong, and not pointed at', rows.filter(r => !r.supported && !r.kind).map(said));
  details('Right, but pointed at', rows.filter(r => r.supported && r.kind).map(r => r.text));
}

if (model && (!only || only === 'fixes')) {
  const drafts = await read('fix-cases.json'), team = validateTeam(templates.find(t => t.id === 'message').team);
  const parts = [], others = [], began = performance.now();
  for (const { goal, notes, loose, missed, text } of drafts) {
    const problems = [...missed, ...(loose.length ? [takeOut(loose)] : [])];
    const keep = standards(team).filter(c => !missed.some(m => m.startsWith(c)));
    const fixed = withoutNotes((await ai.generate(revise(team, { goal, notes: notes.join('\n') }, text, problems, { keep }), signal)).text);
    parts.push(...loose.map(part => ({ text: part, gone: !fixed.includes(part) })));
    others.push(...claims(text).filter(s => !loose.some(part => s.includes(part))).map(s => ({ text: s, same: fixed.includes(s) })));
  }
  console.log('\n' + model + ' fixing ' + drafts.length + ' drafts with planted mistakes, ' + each(began, drafts.length) + '\n');
  console.log('Planted parts taken out'.padEnd(34) + of(parts, p => p.gone));
  console.log('Other sentences left as they were'.padEnd(34) + of(others, o => o.same));
  details('Changed without being asked', others.filter(o => !o.same).map(o => o.text));
}
