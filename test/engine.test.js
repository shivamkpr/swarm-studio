import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFacts, rehearse, reviseByRequest, runJob } from '../lib/engine.js';
import { readDesign } from '../lib/design.js';
import { budget, forms, patterns, validateTeam, workers } from '../lib/spec.js';
import { templates } from '../lib/templates.js';

const [{ team: base, brief }] = templates;
const parallel = { ...base, mode: 'parallel' }, letter = { ...parallel, form: 'message' };
const good = n => JSON.stringify({ checks: Array.from({ length: n }, (_, i) => ({ n: i + 1, met: true, why: 'Yes' })) });
const asked = system => system.split('Checks:\n')[1].split('\n\n')[0].split('\n').length;
const listed = data => JSON.parse(data.slice('DATA\n'.length)).sentences;
// The fact check's reply: every sentence is in the notes, except the parts listed in `loose`.
const sourced = (data, loose = []) => JSON.stringify(Object.fromEntries(listed(data).map((s, i) => {
  const part = loose.find(p => s.includes(p));
  return [i + 1, part === undefined ? 'note 1' : 'unbacked: ' + part];
})));
const missing = (n, which) => JSON.stringify({ checks: Array.from({ length: n }, (_, i) => ({ n: i + 1, met: i + 1 !== which, why: i + 1 === which ? 'No stop point' : 'Yes' })) });

// `reply` receives { kind, system, data, count } and returns text or throws.
function setup(plan, reply, { who = 'team', concurrency = 3 } = {}) {
  const team = validateTeam({ ...base, ...plan });
  const stop = new AbortController();
  const calls = [], seen = {};
  const kindOf = s => s.startsWith('You coordinate') ? 'plan' : s.startsWith('You check facts') ? 'facts' : s.startsWith('You check') ? 'check' : s.startsWith('Improve') ? 'revise'
    : s.includes('Weigh the drafts') ? 'edit' : s.startsWith('You write') ? 'solo' : 'work';
  const usual = { plan: '{"jobs":[{"role":3,"focus":"Watch costs"},{"role":1,"focus":"Ask about demand"}]}',
    work: 'Finding [1]', edit: 'Team answer [1]', solo: 'Solo answer [2]', revise: 'Better answer [1]' };
  const runtime = { concurrency, async generate({ system, data }) {
    const kind = kindOf(system);
    const call = { kind, system, data, count: seen[kind] = (seen[kind] ?? 0) + 1 };
    calls.push(call);
    return { text: await reply?.(call, stop) ?? (kind === 'check' ? good(asked(system)) : kind === 'facts' ? sourced(data) : usual[kind]) };
  } };
  return { calls, stop, team, runtime, run: () => runJob({ team, brief, who }, { runtime, signal: stop.signal }) };
}
const kinds = calls => calls.map(c => c.kind);

test('the coordinator picks who joins, and specialists working together do not see each other', async () => {
  const { calls, run } = setup({}, ({ kind, system }) => kind === 'work' ? (system.includes('Skeptic') ? 'Cost worry [3]' : 'Demand looks real [2]') : null);
  const { status, entries, trace } = await run();
  assert.equal(status, 'done');
  assert.deepEqual(kinds(calls), ['plan', 'work', 'work', 'edit', 'check', 'facts']);
  assert.match(calls[1].data, /Watch costs/);
  assert.doesNotMatch(calls[2].data, /Watch costs|Cost worry/);
  assert.match(calls[3].data, /Cost worry[\s\S]*Demand looks real/);
  assert.ok(!trace.some(s => s.name === 'Producer'));
  assert.equal(entries.team.usage.calls, 6);
});

test('in a relay each specialist sees only the draft before, and the editor sees all of them', async () => {
  const { calls, run } = setup({ mode: 'relay', refine: false }, ({ kind, count }) => kind === 'work' ? 'Draft number ' + count + ' [1]' : null);
  await run();
  assert.match(calls[1].data, /Draft number 1/);
  assert.doesNotMatch(calls[2].data, /Draft number 1/);
  assert.match(calls[2].data, /Draft number 2/);
  assert.match(calls[3].data, /Draft number 1[\s\S]*Draft number 3/);
});

test('one failed specialist is reported, its reply is kept, and the others’ work still becomes a result', async () => {
  const { calls, run } = setup({ ...parallel, retry: false }, ({ kind, system }) => {
    if (kind === 'work' && system.includes('Producer')) throw new Error('Model crashed');
  });
  const { status, entries, trace } = await run();
  assert.equal(status, 'done');
  assert.match(entries.team.warnings[0], /Producer didn’t finish/);
  assert.match(calls.find(c => c.kind === 'edit').data, /"notCovered": \[\s*"Producer"/);
  assert.equal(trace.find(s => s.name === 'Producer').state, 'failed');
});

test('an unusable plan from the coordinator falls back to the whole team instead of failing', async () => {
  const { calls, run } = setup({}, ({ kind }) => kind === 'plan' ? '{"jobs":[{"role":1,"focus":"a"},{"role":1,"focus":"b"}]}' : null);
  const { entries, trace } = await run();
  assert.equal(kinds(calls).filter(k => k === 'plan').length, 2);
  assert.equal(kinds(calls).filter(k => k === 'work').length, 3);
  assert.match(entries.team.warnings[0], /every specialist took part/);
  assert.match(trace[0].rejected, /"focus":"b"/);
});

test('honest answers without a citation pass; a note that does not exist is retried once, then flagged', async () => {
  const { calls, run } = setup({ ...parallel, refine: false }, ({ kind, system }) =>
    kind !== 'work' ? null : system.includes('Skeptic') ? 'No note supports a staffing risk.' : system.includes('Listener') ? 'Proven [9]' : 'Fits [1, 4]');
  const { status, trace } = await run();
  assert.equal(status, 'done');
  assert.equal(kinds(calls).filter(k => k === 'work').length, 4);
  assert.equal(trace.find(s => s.name === 'Skeptic').warnings.length, 0);
  assert.match(trace.find(s => s.name === 'Listener').warnings[0], /note 9, which does not exist/);
});

test('a missed check triggers one revision, which is kept only if it scores higher', async () => {
  const count = base.criteria.length;
  const better = setup(parallel, ({ kind, count: n }) => kind === 'check' && n === 1 ? missing(count, 4) : null);
  const kept = (await better.run()).entries.team;
  assert.match(better.calls.find(c => c.kind === 'revise').system, /Says when to stop Problem: No stop point/);
  assert.equal(kept.text, 'Better answer [1]');
  assert.equal(kept.before.text, 'Team answer [1]');
  assert.ok(kept.checks.every(c => c.met));

  const worse = setup(parallel, ({ kind, count: n }) => kind === 'check' ? (n === 1 ? missing(count, 4) : JSON.stringify({ checks: base.criteria.map((_, i) => ({ n: i + 1, met: false, why: '' })) })) : null);
  const first = (await worse.run()).entries.team;
  assert.equal(first.text, 'Team answer [1]');
  assert.match(first.warnings[0], /first version was kept/);
  assert.equal(kinds(worse.calls).filter(k => k === 'revise').length, 1);

  // Fixing one check by breaking another isn't progress.
  const swapped = setup(parallel, ({ kind, count: n }) => kind === 'check' ? missing(count, n === 1 ? 4 : 1) : null);
  assert.equal((await swapped.run()).entries.team.text, 'Team answer [1]');
  const { system } = swapped.calls.find(c => c.kind === 'revise');
  assert.match(system, /Don’t lose any of it:\n1\. Recommends one experiment, not several\n2\. /);
  assert.doesNotMatch(system.split('Don’t lose any of it:')[1].split('\n\n')[0], /Says when to stop/);
});

test('a result that names its authors is rewritten, so the choice stays blind', async () => {
  const { calls, run } = setup(parallel, ({ kind }) => kind === 'edit' ? 'The Skeptic warned about cost [3].' : null);
  const { team } = (await run()).entries;
  assert.match(calls.find(c => c.kind === 'revise').system, /Problems to fix:\n1\. It gives away how it was made by mentioning “Skeptic”/);
  assert.deepEqual([team.text, team.reveals, team.before.named], ['Better answer [1]', null, 'Skeptic']);

  // A better score never buys a rewrite that starts naming its authors.
  const leaky = setup(parallel, ({ kind, count }) => kind === 'check' && count === 1 ? missing(4, 4) : kind === 'revise' ? 'The Skeptic warned about cost, so stop at three [3].' : null);
  const kept = (await leaky.run()).entries.team;
  assert.deepEqual([kept.text, kept.reveals], ['Team answer [1]', null]);
  assert.match(kept.warnings[0], /gave away who wrote it/);
});

test('a checker that never answers properly leaves the result unscored rather than losing it', async () => {
  const { run } = setup(parallel, ({ kind }) => kind === 'check' ? 'Looks great!' : null);
  const { status, entries } = await run();
  assert.equal(status, 'done');
  assert.equal(entries.team.checks, null);
  assert.match(entries.team.warnings[0], /check didn’t finish/);
});

test('the one-agent twin gets the same notes, checks and lessons, but none of the team’s work', async () => {
  const lessons = [{ text: 'Start this week' }];
  const { calls, run } = setup({ ...parallel, lessons }, ({ kind }) => kind === 'work' ? 'Secret team finding [1]' : null, { who: 'both' });
  const { status, entries } = await run();
  assert.equal(status, 'done');
  const solo = calls.find(c => c.kind === 'solo'), edit = calls.find(c => c.kind === 'edit');
  for (const part of [...base.criteria, 'Start this week']) for (const call of [solo, edit]) assert.ok(call.system.includes(part));
  for (const role of base.roles) assert.ok(solo.system.includes(role.task) && !solo.system.includes(role.name), role.name);
  assert.match(solo.data, /eight open seats/);
  assert.doesNotMatch(solo.data + solo.system, /Secret team finding|Weigh the drafts/);
  assert.equal(entries.solo.text, 'Solo answer [2]');
  assert.equal(entries.solo.usage.calls, 3);
});

test('one agent on its own is asked exactly what it’s asked in a comparison, and no specialist runs', async () => {
  const both = setup({}, null, { who: 'both' }), alone = setup({}, null, { who: 'solo' });
  await both.run();
  const { status, entries } = await alone.run();
  assert.deepEqual([status, Object.keys(entries), kinds(alone.calls)], ['done', ['solo'], ['solo', 'check', 'facts']]);
  const asked = ({ calls }) => calls.find(c => c.kind === 'solo');
  assert.deepEqual([asked(alone).system, asked(alone).data], [asked(both).system, asked(both).data]);
});

test('if one side of a comparison fails, the other is still delivered', async () => {
  const { run } = setup({ ...parallel, retry: false }, ({ kind }) => { if (kind === 'solo') throw new Error('No answer'); }, { who: 'both' });
  const { status, entries, problems } = await run();
  assert.equal(status, 'partial');
  assert.ok(entries.team.text);
  assert.equal(problems.solo, 'No answer');
});

test('when everything fails the run says why and keeps the rejected replies', async () => {
  const { run } = setup({ ...parallel, retry: false }, ({ kind }) => { if (kind === 'work') throw new Error('Out of memory'); });
  const { status, problems, trace } = await run();
  assert.equal(status, 'failed');
  assert.match(problems.team, /None of the specialists finished. Out of memory/);
  assert.equal(trace.length, 3);
});

test('no mix of settings and bad replies can go over the promised call limit', async () => {
  // Every step needs its second try, and every result has something to fix. That uses all the calls there are.
  const worst = ({ kind, system, data, count }) => !system.includes('Your last reply') ? 'nonsense ' + count + ' [99]'
    : kind === 'check' ? missing(4, 1) : kind === 'facts' ? sourced(data, ['']) : kind + ' text ' + count + ' [99]';
  for (const mode of Object.keys(patterns)) for (const form of Object.keys(forms)) for (const retry of [true, false]) for (const refine of [true, false]) for (const who of Object.keys(workers)) {
    for (const reply of [() => 'nonsense [99]', ({ kind }) => kind === 'check' ? missing(4, 1) : 'text [99]', worst]) {
      const { calls, team, run } = setup({ mode, form, retry, refine }, reply, { who });
      const { trace } = await run();
      const { most } = budget(team, who, brief.notes), about = [mode, form, retry, refine, who, calls.length].join(' ');
      assert.ok(calls.length <= most, about);
      // Running into the limit would mean the promise was too low.
      assert.ok(!trace.some(s => /call limit/.test(s.problem)), about);
      if (reply === worst && retry) assert.equal(calls.length, most, about);
    }
  }
});

test('in something to send, only the part the notes don’t say is sent back, once, and only new sentences are looked up again', async () => {
  const { calls, run } = setup(letter, ({ kind, data }) => kind === 'edit' ? 'Nobody has paid yet. Eight seats are open [1], and they always sell out.'
    : kind === 'revise' ? 'Nobody has paid yet. Eight seats are open [1].' : kind === 'facts' ? sourced(data, ['and they always sell out']) : null);
  const { team } = (await run()).entries;
  assert.match(calls.find(c => c.kind === 'revise').system, /Problems to fix:\n1\. The goal and the notes don’t say the following\.[^\n]*: “and they always sell out”\n/);
  assert.deepEqual(calls.filter(c => c.kind === 'facts').map(c => listed(c.data)), [['1. Nobody has paid yet.', '2. Eight seats are open, and they always sell out.'], ['1. Eight seats are open.']]);
  assert.deepEqual([team.text, team.unbacked, team.before.unbacked, team.warnings],
    ['Nobody has paid yet. Eight seats are open [1].', [], [{ sentence: 'Eight seats are open, and they always sell out.', part: 'and they always sell out' }], []]);
});

test('an answer is looked up once, at the end, and what’s found is listed but never rewritten', async () => {
  const { calls, run } = setup(parallel, ({ kind, count, data }) => kind === 'check' && count === 1 ? missing(4, 4)
    : kind === 'revise' ? 'Open on Friday, and stop below three bookings.' : kind === 'facts' ? sourced(data, ['Open on Friday']) : null);
  const { team } = (await run()).entries;
  assert.deepEqual(kinds(calls).slice(3), ['edit', 'check', 'revise', 'check', 'facts']);
  assert.deepEqual([team.text, team.unbacked, team.warnings], ['Open on Friday, and stop below three bookings.', [{ sentence: 'Open on Friday, and stop below three bookings.', part: 'Open on Friday' }], []]);

  const fine = setup(parallel, ({ kind, data }) => kind === 'facts' ? sourced(data, ['Team']) : null);
  assert.deepEqual([(await fine.run()).entries.team.unbacked.length, kinds(fine.calls).slice(3)], [1, ['edit', 'check', 'facts']]);
});

test('the part that goes too far is quoted from the sentence, or it’s the whole sentence', () => {
  const list = ['We found the fault, and it’s fixed.', 'Nobody was hurt.', 'It will sell out.', 'Dana replies in a day.', 'Thank you.'];
  const { value } = readFacts(list)(JSON.stringify({ 1: 'unbacked: "And it\'s fixed."', 2: 'note 1', 3: 'unbacked', 4: 'unbacked: within 24 hours', 5: 'no claim' }));
  assert.deepEqual(value, [{ sentence: list[0], part: 'and it’s fixed' }, { sentence: list[2], part: list[2] }, { sentence: list[3], part: list[3] }]);
  assert.throws(() => readFacts(['It will sell out.'])('{"1":{"unsupported":"sell out"}}'), /one for every sentence/, 'a reply in another shape is asked for again');
});

test('a gap left for the person never counts as made up, so nothing asks the editor to take it out', async () => {
  const text = 'The hall opens on [date], and [who?] brings the key.';
  const { calls, run } = setup(letter, ({ kind }) => kind === 'edit' ? text : kind === 'facts' ? '{"1":"unbacked: [date]"}' : null);
  const { team } = (await run()).entries;
  assert.deepEqual([team.text, team.unbacked, kinds(calls).includes('revise'), team.flags.map(f => f.sentence)], [text, [], false, ['[date]', '[who?]']]);
  assert.equal(readFacts(['It opens on [date].'])('{"1":"unbacked: opens on [date]"}').value.length, 1, 'but a claim around a gap still does');
});

test('a currency nobody gave is sent back even if the fact check misses it', async () => {
  const { run } = setup(letter, ({ kind }) => ({ edit: 'It takes $45 [4].', revise: 'It takes 45 [4].' })[kind]);
  const { team } = (await run()).entries;
  assert.deepEqual([team.text, team.unbacked, team.before.unbacked], ['It takes 45 [4].', [], [{ sentence: 'It takes $45.', part: '$' }]]);
});

test('a better score never pays for an extra claim the notes don’t support, or for one nobody could look up', async () => {
  for (const [look, why] of [[({ data }) => sourced(data, ['always drops']), /added something your notes don’t say, so the first version was kept/],
    [({ data, count }) => count === 1 ? sourced(data) : '{}', /checking it didn’t finish, so the first version was kept/]]) {
    const { run } = setup(letter, call => call.kind === 'check' && call.count === 1 ? missing(4, 4)
      : call.kind === 'revise' ? 'Stop below three bookings, because demand always drops.' : call.kind === 'facts' ? look(call) : null);
    const { team } = (await run()).entries;
    assert.deepEqual([team.text, team.unbacked], ['Team answer [1]', []]);
    assert.match(team.warnings[0], why);
  }
});

test('a fact check that fails leaves the other check working, and without notes it never runs', async () => {
  const broken = setup(parallel, ({ kind, count }) => kind === 'facts' ? '{"1":""}' : kind === 'check' && count === 1 ? missing(4, 4) : null);
  const { team } = (await broken.run()).entries;
  assert.deepEqual([team.text, team.unbacked, team.checks.every(c => c.met)], ['Better answer [1]', null, true]);
  assert.match(team.warnings.join(), /fact check didn’t finish/);

  const { calls, runtime, stop, team: plan } = setup(parallel, ({ kind }) => ({ work: 'An idea', edit: 'An answer' })[kind]);
  const { entries } = await runJob({ team: plan, brief: { ...brief, notes: '' }, who: 'team' }, { runtime, signal: stop.signal });
  assert.deepEqual([kinds(calls).includes('facts'), entries.team.unbacked, entries.team.warnings], [false, null, []]);
});

test('stopping an answer’s last look keeps the text, and says that nobody looked', async () => {
  const { run } = setup(parallel, ({ kind }, stop) => { if (kind === 'facts') stop.abort(); return null; });
  const { status, entries } = await run();
  assert.deepEqual([status, entries.team.text, entries.team.unbacked], ['done', 'Team answer [1]', null]);
  assert.match(entries.team.warnings.join(), /fact check didn’t finish/);
});

test('only the first 40 sentences are looked up, and a longer result or change says so', async () => {
  const long = Array.from({ length: 41 }, (_, i) => 'Line ' + (i + 1) + ' is new.').join(' ');
  const { calls, run, runtime, stop, team } = setup(parallel, ({ kind }) => ['edit', 'revise'].includes(kind) ? long : null);
  const { entries } = await run();
  const revision = await reviseByRequest({ team, brief, text: 'Old answer', request: 'Longer' }, { runtime, signal: stop.signal });
  assert.deepEqual(calls.filter(c => c.kind === 'facts').map(c => listed(c.data).length), [40, 40]);
  assert.deepEqual([entries.team.unbacked, entries.team.skipped, revision.unbacked], [[], true, []]);
  for (const { warnings } of [entries.team, revision]) assert.match(warnings.join(), /only the first 40 sentences/);
});

test('stopping ends every waiting step and starts no new calls', async () => {
  const { calls, run } = setup({ mode: 'relay' }, ({ kind }, stop) => { if (kind === 'work') stop.abort(); return null; }, { who: 'both', concurrency: 1 });
  const { status, trace } = await run();
  assert.equal(status, 'stopped');
  assert.equal(calls.length, 1);
  assert.ok(trace.every(s => s.state === 'stopped'));
});

test('a requested change reaches the model with the current text, and the result is checked again', async () => {
  const { calls, runtime, stop, team } = setup({}, null);
  const revision = await reviseByRequest({ team, brief, text: 'Old answer', request: 'Make it cheaper' }, { runtime, signal: stop.signal });
  assert.match(calls[0].system, /asked for this[\s\S]*1\. Make it cheaper/);
  assert.match(calls[0].data, /Old answer/);
  assert.match(calls[1].system, /5\. It does everything the reader asked for: “Make it cheaper”/);
  assert.equal(revision.text, 'Better answer [1]');
  assert.deepEqual([revision.checks.length, revision.asked.met, revision.usage.calls], [team.criteria.length, true, 3]);
});

test('a change that misses the request gets one more try, and says so if that misses it too', async () => {
  const change = async misses => {
    const { calls, runtime, stop, team } = setup({}, ({ kind, count }) => kind === 'revise' ? 'Try ' + count : kind === 'check' && count <= misses ? missing(5, 5) : null);
    return { calls, ...await reviseByRequest({ team, brief, text: 'Old answer', request: 'Four lines, and keep the stop point' }, { runtime, signal: stop.signal }) };
  };
  const fixed = await change(1);
  assert.deepEqual([fixed.text, fixed.asked.met, fixed.usage.calls], ['Try 2', true, 5]);
  assert.match(fixed.calls[2].system, /2\. The last try missed part of that request. No stop point/);
  assert.match(fixed.calls[2].data, /Old answer/);
  const halted = setup({}, ({ kind, count }, stop) => { if (kind === 'revise' && count === 2) stop.abort(); return kind === 'revise' ? 'Try ' + count : missing(5, 5); });
  const first = await reviseByRequest({ team: halted.team, brief, text: 'Old answer', request: 'Shorter' }, { runtime: halted.runtime, signal: halted.stop.signal });
  assert.deepEqual([first.text, first.asked.met], ['Try 1', false], 'stopping the second try keeps the first');
  const cited = setup({}, ({ kind, count }, stop) => { if (kind !== 'revise') return null; if (count === 2) stop.abort(); return 'Try ' + count + ' [99]'; });
  const half = await reviseByRequest({ team: cited.team, brief, text: 'Old answer', request: 'Shorter' }, { runtime: cited.runtime, signal: cited.stop.signal });
  assert.deepEqual([half.text, half.checks], ['Try 1 [99]', null], 'and so does stopping while it corrects itself');
  const still = await change(2);
  assert.deepEqual([still.text, still.asked, still.usage.calls], ['Try 1', { met: false, why: 'No stop point' }, 5]);
});

test('after a change, finds are pointed out and not rewritten, and what the person asked for counts as known', async () => {
  const { calls, runtime, stop, team } = setup({}, ({ kind, data }) => kind === 'revise' ? 'It costs 35 on 9 May. It will sell out.' : kind === 'facts' ? sourced(data, ['sell out']) : null);
  const revision = await reviseByRequest({ team, brief, text: 'Old answer', request: 'Say it is 9 May', earlier: ['Charge 35'] }, { runtime, signal: stop.signal });
  assert.deepEqual(kinds(calls), ['revise', 'check', 'facts']);
  assert.match(calls[2].data, /Charge 35\\nSay it is 9 May/);
  assert.deepEqual([revision.unbacked, revision.flags], [[{ sentence: 'It will sell out.', part: 'sell out' }], []]);

  const unread = setup({}, ({ kind }) => kind === 'facts' ? '{}' : null);
  const { warnings } = await reviseByRequest({ team: unread.team, brief, text: 'Old answer', request: 'Shorter' }, { runtime: unread.runtime, signal: unread.stop.signal });
  assert.match(warnings.join(), /fact check didn’t finish/);
});

test('a lesson that was ignored is caught by the check and fixed like any other', async () => {
  const lessons = [{ text: 'Name a price' }];
  const { calls, run } = setup({ ...parallel, lessons }, ({ kind, count }) => kind === 'check' && count === 1 ? missing(5, 5) : null);
  const { team } = (await run()).entries;
  assert.match(calls.find(c => c.kind === 'revise').system, /Problems to fix:\n1\. Name a price Problem: No stop point/);
  assert.deepEqual([team.text, team.checks.length, team.before.checks[4].met], ['Better answer [1]', 5, false]);
});

test('an AI-designed team is cleaned up and validated before anyone sees it', () => {
  const raw = { one_agent_enough: true, reason: 'Short job.', name: 'x'.repeat(90), pattern: 'relay', deliverable: 'A list',
    roles: [{ name: 'A', task: 'Look' }, { name: 'B', task: 'Sort' }], criteria: ['Short', '', 'Clear', 'Dated', 'True', 'Kind', 'Extra'] };
  const { team, advice } = readDesign(raw);
  assert.equal(team.name.length, 56);
  assert.equal(team.criteria.length, 4);
  assert.deepEqual(advice, { oneAgent: true, reason: 'Short job.' });
  assert.deepEqual([team, ...['advice', 'reply', 'Email', 'poem'].map(kind => readDesign({ ...raw, kind }).team)].map(t => t.form), ['answer', 'answer', 'message', 'message', 'answer']);
  assert.throws(() => readDesign({ ...raw, roles: [raw.roles[0]] }), /2 to 4/);
  assert.throws(() => readDesign({ ...raw, pattern: 'mesh' }), /works together/);
});

test('the team, the one agent and a fix are all told not to write a decision as a letter, or make up who does it', async () => {
  for (const form of ['answer', 'message']) {
    const { calls, run } = setup({ ...parallel, form }, ({ kind, count }) => kind === 'check' && count < 3 ? missing(4, 4) : null, { who: 'both' });
    await run();
    const writing = calls.filter(c => ['edit', 'solo', 'revise'].includes(c.kind)).map(c => c.system);
    assert.equal(writing.length, 4);
    for (const system of writing) assert.deepEqual([/leave out any greeting/.test(system), /\[who\?\]/.test(system), /reads like one: a greeting/.test(system)], [form === 'answer', form === 'answer', form === 'message']);
    // A plan's own dates and targets can't be in the notes. A promise in a message has to be.
    for (const { system } of calls.filter(c => c.kind === 'facts')) assert.equal(/it only recommends, plans, proposes/.test(system), form === 'answer');
  }
});

test('a rehearsal lists exactly what each step is sent, and never pretends to have an answer', () => {
  const { steps } = rehearse({ team: validateTeam({ ...base, mode: 'relay', required: 'budget cap', lessons: [{ text: 'Name a price' }] }), brief: { goal: 'Decide', notes: 'See table [12].' } });
  assert.deepEqual(steps.map(s => [s.name, s.gets]), [
    ['Listener', 'the goal and 1 note'], ['Producer', 'the goal, 1 note and Listener’s draft'], ['Skeptic', 'the goal, 1 note and Producer’s draft'],
    ['Editor', 'the goal, 1 note, 4 checks, 1 lesson and up to 3 drafts'], ['Checker', 'the goal, 1 note, 4 checks, 1 lesson and the result'], ['You', 'the final result']
  ]);
});
