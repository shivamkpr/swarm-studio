import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citations, revealing, worthChecking } from '../lib/checks.js';
import { evidence, trackRecord, verdict } from '../lib/record.js';
import { budget, readTeamFile, validateTeam } from '../lib/spec.js';
import { sample, templates } from '../lib/templates.js';

const notes = 'Thursday has eight open seats.\nFour visitors asked for a shorter class.\nA new ink order would exceed the budget.\nThe front room is free for 45 minutes.';

test('citations accept groups and ranges, ignore years and report notes that do not exist', () => {
  assert.deepEqual(citations('Seats [1, 2] and room [3-4], booked for [2026].', 4), { known: [1, 2, 3, 4], unknown: [] });
  assert.deepEqual(citations('See [9].', 4), { known: [], unknown: [9] });
});

test('a made-up number with a real citation is flagged; supported and honest statements are not', () => {
  const why = text => worthChecking(text, notes).map(f => f.why);
  assert.match(why('We have 500 confirmed paying customers [3].')[0], /“500” isn’t in note 3/);
  assert.match(why('Growth will reach 30% next month.')[0], /“30%” isn’t in your notes/);
  assert.match(why('This is proven [7].')[0], /only 4 notes/);
  for (const fine of ['4 visitors asked for a shorter class [2].', 'Eight seats are open. [1]', 'No note supports a staffing risk.', '1. Use the front room for 45 minutes [4].', 'Try one class [2].', 'Demand is there, though it is unproven [2].', 'Problem 1: people want something quicker [2].', '**Step 2:** Pick a date.']) {
    assert.deepEqual(why(fine), [], fine);
  }
  assert.deepEqual(worthChecking('Anything 99 [1].', ''), []);
});

test('numbers worked out from one note are accepted, and a count is never taken for a percentage', () => {
  const app = 'Of 200 people who joined, 62 came back in their second week.\nWe have one developer and three weeks.\nThe hall costs 35 an evening.';
  const flags = text => worthChecking(text, app).length;
  for (const fine of ['About 31% came back [1].', 'So 69% never returned [1].', 'That leaves 138 people who didn’t come back [1].', 'Four evenings would cost 140 [3].', 'With 62 returning, a list would take over three weeks [1].', '31% came back.', 'Thirty-one percent came back [1].', 'A hundred evenings for the 200 is unlikely, but 165 more than one evening’s cost is what we have [1, 3].']) assert.equal(flags(fine), 0, fine);
  for (const wrong of ['62% of people came back [1].', '32% came back [1].', 'Only 41 came back [1].', '62 percent left [1].', 'It would cost 90 [3].']) assert.equal(flags(wrong), 1, wrong);
});

test('a number from one note that cites another is caught, and shares are left alone', () => {
  const stall = 'A pitch costs 45 a day.\nA wrap sells for 7 and uses 2.20 of ingredients.\nThe stall sold 96 wraps on Saturday and 61 on Sunday.\nSeveral people asked for a gluten-free wrap.';
  const why = text => worthChecking(text, stall).map(f => f.why);
  assert.deepEqual(why('Ingredients cost 2.20 per wrap [1].'), ['“2.20” is in note 2, not note 1.']);
  assert.deepEqual(why('You sold 61 on the second day [2, 4].'), ['“61” is in note 3, not notes 2 and 4.']);
  for (const fine of ['Two thirds of the wraps went early [3].', 'Roughly one customer in nine paid cash.', 'Nearly two in three came back.', 'Budget 45 for every market you book [1].', 'At 7 each, Saturday took 672 [2, 3].']) assert.deepEqual(why(fine), [], fine);
  assert.deepEqual(why('One batch in 20 minutes is possible.'), ['“20” isn’t in your notes.']);
  assert.deepEqual(why('We surveyed 500 customers in 12 cities.'), ['“500” and “12” aren’t in your notes.']);
  assert.deepEqual(why('Test 50 people first.'), ['“50” isn’t in your notes.']);
  assert.deepEqual(worthChecking('Give it two weeks [2].', 'Two people asked.\nThe hall is free.').length, 0, 'small number words are too common to pin on a note');
});

test('text that gives away how it was made is caught, unless the brief itself uses the word', () => {
  const roles = [{ name: 'Skeptic' }, { name: 'QA' }, { name: 'Audience' }, { name: 'Safety' }, { name: 'Cost checker' }, { name: 'Timing' }, { name: 'Supporter' }, { name: 'Opponent' }];
  const brief = { goal: 'Fill seats', notes };
  const leaks = ['The Skeptic warned about cost.', 'As the skeptic warned, cost matters.', 'QA found a gap.', 'One draft said Tuesday.', 'Both specialists agree.', 'The other agents differ.',
    'Skeptic: this could fail.', '**Cost checker:** it is too dear.', 'According to Skeptic, demand is unproven.', 'Audience: parents.\nTiming: Thursday.', 'The coordinator chose two of them.',
    'Run one class.\n\n### Skeptic\nThis could fail.', '**Skeptic** — this could fail.', 'Skeptic highlights the cost.', 'Skeptic’s concern is cost.', 'Supporter said demand is real.', '## Supporter\nYes.\n## Opponent\nNo.', 'The drafts disagree about Tuesday.'];
  for (const text of leaks) assert.ok(revealing(text, roles, brief), text);
  for (const text of ['Run one class.', 'Audience: parents of young children.', 'The audience is mostly parents.', 'Some people are skeptical.', 'Hire an electrical specialist.', 'Ask the volunteer coordinator for keys.', 'Print a safety checklist.', 'Safety checks take an hour.', 'The specialist should visit on Monday.', 'Tom sends the first draft of the newsletter.', 'A supporter said they would pay.', '## Audience\nParents of young children.']) assert.equal(revealing(text, roles, brief), null, text);
  assert.equal(revealing('Ask the Skeptic column.', roles, { ...brief, notes: 'The Skeptic column runs weekly.' }), null);
  assert.equal(revealing('Finish the draft.', roles, { ...brief, goal: 'Finish the first draft of my essay' }), null);
});

test('the verdict waits for evidence, admits possible luck and counts ties and rejections', () => {
  const code = (team, solo, tie, neither) => verdict({ team, solo, tie, neither }).code;
  assert.deepEqual([code(4, 0), code(5, 0), code(7, 0), code(8, 0), code(0, 8), code(3, 2), code(11, 1)], ['early', 'leaning', 'leaning', 'team', 'solo', 'close', 'team']);
  assert.deepEqual([code(5, 0, 40, 40), code(1, 0, 4), code(1, 1, 0, 3), code(1, 0, 2, 2)], ['unclear', 'same', 'weak', 'unclear']);
  assert.match(verdict({ team: 5, solo: 0 }).text, /5 of 5 clear choices. That could still be luck/);
});

test('checking after every choice rarely fools someone with no preference', () => {
  let seed = 7;
  const flip = () => (seed = (seed * 48271) % 2147483647) % 2 === 0;
  let fooled = 0;
  for (let user = 0; user < 4000; user++) {
    for (let wins = 0, n = 1; n <= 40; n++) {
      wins += flip();
      if (evidence(wins, n - wins) >= 20) { fooled++; break; }
    }
  }
  assert.ok(fooled / 4000 <= 0.05, String(fooled / 4000));
});

test('only blind, finished comparisons count towards the record, split by team version', () => {
  const use = calls => ({ usage: { calls, ms: calls * 10 } });
  const run = (choice, version, blind = true) => ({
    compare: true, team: { version }, entries: { team: use(6), solo: use(2) },
    judged: { choice, blind, scores: { team: [1, 0.5], solo: [0, null] } }
  });
  const record = trackRecord([run('team', 1), run('solo', 1), run('tie', 2), run('team', 2, false), { compare: true, entries: {}, judged: null }], 2);
  assert.deepEqual([record.total, record.team, record.solo, record.tie, record.leftOut], [3, 1, 1, 1, 1]);
  assert.equal(record.calls, 3);
  assert.equal(record.teamScore, 0.75);
  assert.equal(record.soloScore, 0);
  assert.deepEqual(record.versions.map(v => [v.version, v.total]), [[1, 2], [2, 1]]);
  assert.match(record.basis, /every version. Version 2 has 1 comparison/);
  const later = trackRecord([...Array.from({ length: 8 }, () => run('team', 1)), ...Array.from({ length: 5 }, () => run('tie', 2))], 2);
  assert.deepEqual([later.verdict.code, later.basis], ['same', 'Based on version 2 only.']);
});

test('the handwritten example shows the flags the real rules would raise, one on each side', () => {
  for (const side of ['team', 'solo']) {
    const { text, flags, reveals } = sample.entries[side];
    assert.deepEqual(worthChecking(text, sample.brief.notes, sample.brief.goal), flags);
    assert.equal(revealing(text, sample.team.roles, sample.brief), reveals);
    assert.equal(flags.length, 1);
  }
});

test('every template is a valid team, and a file from version 0.1 still opens', () => {
  for (const { team, brief } of templates) {
    assert.ok(validateTeam(team).refine);
    assert.ok(brief.goal && brief.notes);
  }
  const old = { name: 'Old team', goal: 'Pick one', notes: 'A fact', mode: 'relay', roles: [{ name: 'Ann', task: 'Look' }], finish: 'One answer', required: '', retry: false };
  const { team, brief } = readTeamFile(old);
  assert.deepEqual(team.criteria, ['One answer']);
  assert.equal(team.retry, false);
  assert.deepEqual(brief, { goal: 'Pick one', notes: 'A fact' });
  assert.throws(() => validateTeam({ ...templates[0].team, criteria: [] }), /good result/);
  assert.throws(() => validateTeam({ ...templates[0].team, roles: [{ name: 'Editor', task: 'x' }] }), /already on every team/);
});

test('the call estimate covers retries, the check and the one-agent twin', () => {
  const team = validateTeam(templates[0].team);
  assert.deepEqual(budget(team, false), { usual: 6, most: 16 });
  assert.deepEqual(budget(team, true), { usual: 8, most: 24 });
  assert.deepEqual(budget({ ...team, mode: 'parallel', refine: false, retry: false }, true), { usual: 5, most: 5 });
});
