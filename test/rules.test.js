import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citations, claims, revealing, unfilled, worthChecking } from '../lib/checks.js';
import { check } from '../lib/prompts.js';
import { evidence, trackRecord, verdict } from '../lib/record.js';
import { budget, readTeamFile, validateTeam, withoutNotes } from '../lib/spec.js';
import { sample, templates } from '../lib/templates.js';

const notes = 'Thursday has eight open seats.\nFour visitors asked for a shorter class.\nA new ink order would exceed the budget.\nThe front room is free for 45 minutes.';

test('citations accept groups and ranges, ignore years and report notes that do not exist', () => {
  assert.deepEqual(citations('Seats [1, 2] and room [3-4], booked for [2026].', 4), { known: [1, 2, 3, 4], unknown: [] });
  assert.deepEqual(citations('See [9].', 4), { known: [], unknown: [9] });
});

test('copying a result takes out its note numbers and nothing else', () => {
  for (const [from, to] of [
    ['Eight seats are open [1][2].', 'Eight seats are open.'], ['Eight seats [1], [2] and one room [4] are free.', 'Eight seats and one room are free.'],
    ['Eight seats are open (see [1] and [3]).', 'Eight seats are open.'], ['[1] Eight seats are open.\n- [2, 3] Four asked.\n2. Book it [4].', 'Eight seats are open.\n- Four asked.\n2. Book it.'],
    ['Dear [name],\n\nSee you in May [2026].\n\n[Your name]', 'Dear [name],\n\nSee you in May [2026].\n\n[Your name]']
  ]) assert.equal(withoutNotes(from), to);
});

test('only sentences that could be wrong are compared with the notes, each of them once', () => {
  assert.deepEqual(claims('Subject: Pool closed in March\n\nDear all,\n\nThe pool closes on Monday [1]. Email Dana.\n\n- The pool closes on Monday.\n\nThanks,\n[Your name]'),
    ['Subject: Pool closed in March', 'The pool closes on Monday.', 'Email Dana.']);
  assert.deepEqual(claims('- [who?] opens the hall at 9. Is it warm?'), ['[who?] opens the hall at 9.', 'Is it warm?']);
});

test('the checker is told the real length, but only for a check about length', () => {
  const system = criterion => check([criterion], { goal: 'Tell them', notes }, 'Eight seats are open [1].\n\n- Book by Friday [2]').system;
  assert.match(system('Under 150 words'), /the result has 7 words/);
  assert.doesNotMatch(system('Says when to stop'), /has \d+ words/);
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

test('a time is the same however it is written, and a changed one is flagged', () => {
  const outage = 'It was down from 10:20 to 11:50.\nAll 640 went out by 14:00.\nThe help desk is open 6 to 8 pm.\nBoth engineers start at 9.';
  const why = text => worthChecking(text, outage).map(f => f.why);
  for (const same of ['They went out by 2:00 PM.', 'By 2 p.m. all of them had gone.', 'It was down from 10.20 am to 11.50 am.', 'It was down for 90 minutes.', 'The help desk is open 18:00–20:00.', 'Call between 6 and 8 pm.', 'They start at 9 am.'])
    assert.deepEqual(why(same), [], same);
  for (const [text, time] of [['They went out by 2:30 PM.', '2:30 PM'], ['They went out by 2 am.', '2 am'], ['It went down at 10:30.', '10:30'], ['They start at 9:15.', '9:15'], ['It was down for 80 minutes.', '80']])
    assert.deepEqual(why(text), ['“' + time + '” isn’t in your notes.'], text);
});

test('a date is the same however it is written, and a plan may set dates of its own', () => {
  const closing = 'The pool is closed from Monday 1 March to Friday 19 March.\nTwelve parents asked for a refund.\nThe office opens at 9.';
  const why = (text, form) => worthChecking(text, closing, '', form).map(f => f.why);
  for (const same of ['It closes on March 1st.', 'It closes from 1 to 19 March.', 'It closes 1–19 Mar.', 'It closes on the 1st of March at 9.', 'It’s shut for 18 days.']) for (const form of ['answer', 'message']) assert.deepEqual(why(same, form), [], same);
  // The notes do say 1, 12 and 19, but not in these dates.
  for (const [text, date] of [['It closes on 1 April.', '1 April'], ['It closes on March 12th.', 'March 12th'], ['It closes from 1 to 12 March.', '12 March']]) {
    assert.deepEqual(why(text, 'message'), ['“' + date + '” isn’t in your notes.'], text);
    assert.deepEqual(why(text, 'answer'), [], text);
  }
  for (const own of ['Reopen on 5, 12 and 19 April.', 'Reopen from Monday 5 to Friday 9 April.', 'Reopen on Monday 5, Wednesday 7 and Friday 9 April.', 'Reopen on 5, 12, 19 April.']) assert.deepEqual(why(own, 'answer'), [], own);
  assert.deepEqual(why('Ask 40 parents by 12 February.', 'answer'), ['“40” isn’t in your notes.']);
  assert.deepEqual(why('It closes on 19 March [2].', 'answer'), ['“19 March” is in note 1, not note 2.']);
  // Notes often name several days at once, and not always in a form that can be read.
  for (const [text, given] of [['Come on 5 March or 12 March.', 'It’s free on 5, 12 and 19 March.'], ['Come on June 10.', 'We can use June 3, 10 and 17.'], ['It runs from 10 to 14 June.', 'Monday 10 to Friday 14 June.'],
    ['Come on 3, 10 or 17 March.', '3 March works.\nSo do 10 March and 17 March.'], ['Bring chairs on March 12.', 'March 12: bring chairs.'], ['Come on 12 March.', 'March: 5/12/19.\nNot 1 April.']]) assert.deepEqual(worthChecking(text, given, '', 'message'), [], given);
  for (const unnamed of ['The hall is free on the 12th.', 'The hall is free on 12/3.']) assert.deepEqual(worthChecking('Book it for 12 March.', unnamed, '', 'message'), [], unnamed);
  assert.deepEqual(worthChecking('In March 2026 we saw 15 people.', 'We saw 15 people in March.', '', 'message').map(f => f.why), ['“2026” isn’t in your notes.']);
  const fair = text => worthChecking(text, 'The fair is on March 14.\n12 stalls are booked.', '', 'message').map(f => f.why);
  for (const right of ['The fair is on March 14, and 12 stalls are booked [1, 2].', 'The fair is on March 14 and 12 stalls are booked [1, 2].']) assert.deepEqual(fair(right), [], right);
  assert.deepEqual(fair('The fair is on March 14, and 25 stalls are booked [1, 2].'), ['“25” isn’t in notes 1 and 2, or anywhere else in your notes.']);
  assert.deepEqual(fair('The fair is on March 14 and 25 stalls are booked [1, 2].'), ['“25 March” isn’t in notes 1 and 2, or anywhere else in your notes.']);
  assert.deepEqual(worthChecking('Come on March 3, 10, or 18.', 'March 3, 10, and 17 are free.', '', 'message').map(f => f.why), ['“18 March” isn’t in your notes.']);
});

test('a weekday that can’t be right is pointed out, going by the dates the person gave', () => {
  const why = (text, given) => worthChecking(text, given).map(f => f.why);
  const picnic = 'The picnic is on Saturday 13 June.', fair = 'The fair is on Saturday 12 December.', market = 'The market is on Sat, March 7th.';
  for (const [text, given, right] of [['Book the van by Friday 3 June.', picnic, '3 June is a Wednesday'], ['Book it on Wednesday 3 June or Friday 5 June, not Friday, June 6.', picnic, 'June 6 is a Saturday'],
    ['Count the money on Monday 5 January.', fair, '5 January is a Tuesday'], ['Order by Monday 27 February.', market, '27 February is a Thursday or Friday'], ['Order by Monday 27 February.', 'The market is on Sat. March 7.', '27 February is a Thursday or Friday'],
    ['Book the van by Friday 3 June.', picnic.replace('The', 'This year’s') + '\nLast year 29 people came.', '3 June is a Wednesday']]) assert.deepEqual(why(text, given), ['Going by the dates you gave, ' + right + '.'], text);
  for (const [text, given] of [['Book the van by Wed 3 June.', picnic], ['Count the money on Tuesday 5 January.', fair], ['Order by Thursday 27 February.', market], ['Order by Friday 27 February.', market],
    ['Book it by Friday 3 June.', 'The hall is free.'], ['Book it by Friday 3 June.', picnic + '\nLast time it was Sunday 5 June.'], ['Book it by Monday 31 June.', picnic],
    ['The last rehearsal is on Monday 14 December.', 'The first rehearsal is on Monday 12 January.']]) assert.deepEqual(why(text, given), [], text + ' ' + given);
  // Here the weekday doesn't belong to the date after it.
  for (const [text, given] of [['Camp starts on Monday, June 8.', 'Camp runs Monday to Friday, June 8 to 12.'], ['Staff work Mon–Fri, June 8–12.', 'Camp starts on Monday, June 8.'], ['Set up on Saturday 13 June.', 'It’s open Friday, Saturday and Sunday, June 12 to 14.'],
    ['The first market is on Saturday, May 2.', 'Every Saturday, May 1 onwards, there’s a market.'], ['The first market is on Friday, May 1.', 'There’s a market every second Saturday, May 1 to September 30.'],
    ['Arrive on Friday, June 12.', 'Camp is Friday night to Sunday, June 12 to 14.'], ['The first swim is on Monday, June 8.', 'We swim Mon/Wed/Fri, June 8 onwards.'], ['The picnic is on Saturday 13 June.', 'Bins are emptied on Tuesday\n13 June is the picnic'], ['The market is on Saturday, March 14.', 'We are closed on Sunday. March 14 is market day.']]) assert.deepEqual(why(text, given), [], text + ' ' + given);
  // And here the dates are from two different years.
  for (const [text, given] of [['Plan next year’s picnic now. Hold it on Saturday 12 June.', picnic], ['Hold it on Saturday 12 June.', picnic + '\nNext year we want it a day earlier.'], ['For 2027, pick Saturday 12 June.', picnic + '\nIn 2027 it moves.'], ['Hold it on Saturday 13 June.', 'Last year it was on Saturday 14 June.']]) assert.deepEqual(why(text, given), [], text + ' ' + given);
  assert.deepEqual(worthChecking('Hold it on Saturday 12 June.', picnic, 'Plan the 2027 picnic.'), []);
  assert.deepEqual(why('Camp starts on Friday, June 8 with 90 places.', 'Camp starts on Monday, June 8.\nThere are 40 places.'), ['Going by the dates you gave, June 8 is a Monday. “90” isn’t in your notes.']);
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

test('a currency sign is flagged only when nothing says what money it is', () => {
  const why = (text, given, goal) => worthChecking(text, given, goal).map(f => f.why);
  assert.deepEqual(why('We took $24 twice [1].', 'We took 24 twice.'), ['The “$” in “$24” isn’t in your notes.']);
  assert.deepEqual(why('It costs 1,800 €.', 'The quote is 1,800.'), ['The “€” in “1,800 €” isn’t in your notes.']);
  for (const [text, given, goal] of [['We took $24 [1].', 'We took 24 dollars.'], ['It costs €1,800 [1].', 'The quote is EUR 1,800.'], ['It costs ₹500 [1].', 'It costs 500.', 'Name a price in rupees.'], ['We took 24 [1].', 'We took 24.']]) assert.deepEqual(why(text, given, goal), [], text);
});

test('a gap left for the person is pointed out once, and note numbers and links are not gaps', () => {
  assert.deepEqual(unfilled('The pool closes on 1 March [1, 2]. Email [name] by [date].\n\n[Fill in the form](https://example.test)\n\n[name]\n- Lock up: [who?]').map(f => f.sentence), ['[name]', '[date]', '[who?]']);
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
  // One agent is suggested only when nothing speaks for the team.
  const alone = (...counts) => !!verdict({ team: counts[0], solo: counts[1], tie: counts[2] }).alone;
  assert.deepEqual([alone(1, 4), alone(0, 8), alone(1, 0, 4), alone(4, 1), alone(8, 0), alone(3, 2), alone(0, 4)], [true, true, true, false, false, false, false]);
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
  assert.deepEqual([team.retry, team.form], [false, 'answer']);
  assert.deepEqual(brief, { goal: 'Pick one', notes: 'A fact' });
  assert.throws(() => validateTeam({ ...templates[0].team, criteria: [] }), /good result/);
  assert.throws(() => validateTeam({ ...templates[0].team, form: 'poem' }), /answer or something to send/);
  assert.throws(() => validateTeam({ ...templates[0].team, roles: [{ name: 'Editor', task: 'x' }] }), /already on every team/);
});

test('the call estimate covers retries, both checks and the one-agent twin', () => {
  const [{ team: first, brief }] = templates, team = validateTeam(first);
  assert.deepEqual(budget(team, 'team'), { usual: 6, most: 16 });
  assert.deepEqual(budget(team, 'both'), { usual: 8, most: 24 });
  assert.deepEqual(budget(team, 'team', brief.notes), { usual: 7, most: 18 });
  assert.deepEqual(budget(team, 'both', brief.notes), { usual: 10, most: 28 });
  assert.deepEqual(budget(team, 'solo', brief.notes), { usual: 3, most: 10 });
  assert.deepEqual(budget({ ...team, form: 'message' }, 'both', brief.notes), { usual: 10, most: 32 });
  assert.deepEqual(budget({ ...team, mode: 'parallel', refine: false, retry: false }, 'both', brief.notes), { usual: 5, most: 5 });
});
