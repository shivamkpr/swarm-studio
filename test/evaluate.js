// Measures two parts of the app on invented examples, written and labeled by AI agents that never saw this code.
//   npm run evaluate                       the "worth checking" rules. No AI is involved.
//   npm run evaluate -- --model=NAME       also how well a model in Ollama on this computer marks results.
// The first set of sentences shaped the rules. Each of the others was scored once, unseen, and its misses then led to
// changes, so today's numbers flatter the rules. The README has the unseen ones too.
import { readFile } from 'node:fs/promises';
import { worthChecking } from '../lib/checks.js';
import { json } from '../lib/engine.js';
import { check } from '../lib/prompts.js';
import { connect } from '../lib/providers.js';

const read = async name => JSON.parse(await readFile(new URL('./' + name, import.meta.url), 'utf8'));
const of = (list, test) => String(list.filter(test).length).padStart(3) + ' of ' + String(list.length).padEnd(3);
const args = process.argv.slice(2), model = args.find(a => a.startsWith('--model='))?.slice(8);

const kinds = [['Right number, wrong note', /^“[^”]+” is in note/], ['Note that doesn’t exist', /^Cites note/], ['Number that isn’t in the notes', /./]];
const rows = (await read('evidence-cases.json')).flatMap(({ set, notes, cases }) => cases.map(([text, supported]) => {
  const [flag] = worthChecking(text, notes.join('\n'));
  return { set, text, supported, why: flag?.why, kind: flag && kinds.find(([, pattern]) => pattern.test(flag.why))[0] };
}));
console.log(rows.length + ' labeled sentences\n\n' + 'Set'.padEnd(34) + 'Wrong, pointed at   Right, pointed at');
for (const set of new Set(rows.map(r => r.set))) {
  const mine = rows.filter(r => r.set === set);
  console.log(set.padEnd(34) + of(mine.filter(r => !r.supported), r => r.kind) + '          ' + of(mine.filter(r => r.supported), r => r.kind));
}
console.log('\n' + 'What it said'.padEnd(34) + 'The sentence was wrong');
for (const [kind] of kinds) if (rows.some(r => r.kind === kind)) console.log(kind.padEnd(34) + of(rows.filter(r => r.kind === kind), r => !r.supported));

const details = (title, lines) => args.includes('--details') && console.log('\n' + title + '\n' + lines.map(l => '  - ' + l).join('\n'));
const said = r => r.text + (r.why ? '  (' + r.why + ')' : '');
details('Wrong, and not pointed at', rows.filter(r => !r.supported && !r.kind).map(said));
details('Right, but pointed at', rows.filter(r => r.supported && r.kind).map(said));

if (model) {
  const signal = new AbortController().signal, ai = await connect({ runtime: 'ollama', model }, { ollamaPort: Number(process.env.SWARM_OLLAMA_PORT ?? 11434) }, signal);
  const marks = [], began = performance.now();
  for (const { goal, notes, criteria, results } of await read('check-cases.json')) for (const { text, met } of results) {
    let checks = [];
    try { checks = json((await ai.generate(check(criteria, { goal, notes: notes.join('\n') }, text), signal)).text).checks ?? []; } catch { /* Counted below as unanswered. */ }
    met.forEach((right, i) => { const mark = checks.find(c => Number(c?.n) === i + 1); marks.push({ check: criteria[i], right, said: mark?.met, why: mark?.why }); });
  }
  console.log('\n' + model + ' marking ' + marks.length + ' checks, ' + Math.round((performance.now() - began) / 1000 / (marks.length / 4)) + ' seconds a result\n');
  console.log('Agreed with the label'.padEnd(34) + of(marks, m => m.said === m.right));
  console.log('Met, but marked as missed'.padEnd(34) + of(marks.filter(m => m.right), m => m.said === false));
  console.log('Missed, but marked as met'.padEnd(34) + of(marks.filter(m => !m.right), m => m.said === true));
  details('Where they differ', marks.filter(m => m.said !== m.right).map(m => (m.right ? 'met: ' : 'missed: ') + m.check + '  (' + (m.why ?? 'no answer') + ')'));
}
