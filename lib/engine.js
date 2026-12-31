// Runs one job: plan, work, write, check it, improve it once, then hand over to a person.
// A failed specialist never throws away the others' work, and every reply is kept in the trace.
import { budget, lines, standards, told, workers } from './spec.js';
import { citations, claims, guessedCurrency, onlyGaps, revealing, unfilled, worthChecking } from './checks.js';
import * as prompts from './prompts.js';

export class Problem extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Usable but flawed. It earns one retry, then it is accepted with a warning.
class Fixable extends Error {
  constructor(message, value) {
    super(message);
    this.value = value;
  }
}

function limiter(size) {
  let free = size;
  const queue = [];
  return async task => {
    if (free > 0) free--;
    else await new Promise(resolve => queue.push(resolve));
    try { return await task(); }
    finally {
      const next = queue.shift();
      if (next) next();
      else free++;
    }
  };
}

export function stopReason(signal, minutes) {
  return signal.reason?.name === 'TimeoutError'
    ? 'The run reached its ' + minutes + '-minute limit.' : 'You stopped this run.';
}

export function caller({ runtime, signal, tries, most, onStep = () => {} }) {
  const trace = [];
  const turn = limiter(runtime.concurrency);
  let used = 0;

  async function call(step, prompt, fix) {
    signal.throwIfAborted();
    if (used >= most) throw new Problem('limit', 'The call limit for this run was reached.');
    used++;
    step.calls++;
    step.state = step.calls > 1 ? 'retrying' : 'working';
    onStep(step, used);
    const system = prompt.system + fix;
    step.sent += system.length + prompt.data.length;
    const began = performance.now();
    try {
      const reply = await runtime.generate({ ...prompt, system }, signal);
      signal.throwIfAborted();
      const text = String(reply.text ?? '').trim();
      step.received += text.length;
      if (reply.tokens) step.tokens = { in: (step.tokens?.in ?? 0) + reply.tokens.in, out: (step.tokens?.out ?? 0) + reply.tokens.out };
      if (reply.warning && !step.warnings.includes(reply.warning)) step.warnings.push(reply.warning);
      return text;
    } finally {
      step.ms += Math.round(performance.now() - began);
    }
  }

  // `read` turns a reply into { value, shown } or throws. Only bad content is retried, never a timeout.
  async function ask(who, prompt, read) {
    const step = { ...who, state: 'waiting', calls: 0, ms: 0, sent: 0, received: 0, tokens: null, warnings: [], output: '' };
    trace.push(step);
    onStep(step, used);
    let usable = null, fix = '';
    const settle = ({ value, shown, warning }) => {
      if (warning) step.warnings.push(warning);
      Object.assign(step, { state: 'done', output: shown ?? value });
      onStep(step, used);
      return value;
    };
    for (let attempt = 1; ; attempt++) {
      let text = '';
      try {
        text = await turn(() => call(step, prompt, fix));
        if (!text) throw new Error('The reply was empty.');
        return settle(read(text));
      } catch (error) {
        const fatal = signal.aborted || error instanceof Problem;
        if (error instanceof Fixable) usable = { value: error.value, warning: error.message };
        if (!fatal && attempt < tries) {
          step.retried = error.message;
          fix = '\n\nYour last reply had this problem: ' + error.message + ' Reply again with it fixed.';
          continue;
        }
        // A change someone asked for keeps its text even when they stop it. Nothing else depends on it.
        if (usable && (!signal.aborted || who.side === 'revise')) return settle(usable);
        Object.assign(step, { state: signal.aborted ? 'stopped' : 'failed', problem: signal.aborted ? 'Stopped.' : error.message, rejected: text });
        onStep(step, used);
        throw fatal ? error : new Problem('bad-reply', error.message);
      }
    }
  }
  return { ask, trace };
}

export function json(text) {
  try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
  catch { throw new Error('It was not valid JSON.'); }
}

const readJobs = roles => text => {
  const { jobs } = json(text);
  const valid = Array.isArray(jobs) && jobs.length && jobs.length <= roles.length &&
    new Set(jobs.map(j => j?.role)).size === jobs.length &&
    jobs.every(j => Number.isInteger(j?.role) && roles[j.role - 1] && typeof j.focus === 'string' && j.focus.trim());
  if (!valid) throw new Error('Use role numbers from the list, once each, with a short focus.');
  const value = jobs.map(j => ({ role: roles[j.role - 1], focus: j.focus.trim().slice(0, 400) }));
  return { value, shown: value.map(j => j.role.name + ': ' + j.focus).join('\n') };
};

const readChecks = list => text => {
  const { checks } = json(text);
  const value = list.map((_, i) => Array.isArray(checks) ? checks.find(c => Number(c?.n) === i + 1) : null);
  if (value.some(c => typeof c?.met !== 'boolean')) throw new Error('Give ' + list.length + ' entries, one for every check, each with "n", "why" and "met".');
  const short = why => why.length > 240 ? why.slice(0, 239).trimEnd() + '…' : why;
  const clean = value.map(c => ({ met: c.met, why: short(String(c.why ?? '').trim()) }));
  return { value: clean, shown: clean.map((c, i) => (c.met ? 'Met: ' : 'Missed: ') + list[i] + (c.why ? ' (' + c.why + ')' : '')).join('\n') };
};

// The part of a sentence that the check named, in the sentence's own words. If it isn't in there, that's the whole sentence.
function partOf(sentence, answer) {
  const plain = text => text.toLowerCase().replace(/[‘’]/g, '\'').replace(/[“”]/g, '"');
  const part = plain(answer).replace(/^.*?unbacked[\s:–—-]*/s, '').replace(/^["']+|["'.!?,;:\s]+$/g, ''), at = part ? plain(sentence).indexOf(part) : -1;
  const rest = at < 0 ? '' : sentence.slice(0, at) + sentence.slice(at + part.length);
  return /[\p{L}\p{N}]/u.test(rest) ? sentence.slice(at, at + part.length) : sentence;
}

// Gives back the sentences that neither the goal nor the notes fully support, each with the part that goes too far.
export const readFacts = list => text => {
  const said = json(text), value = list.map((_, i) => typeof said[i + 1] === 'string' ? said[i + 1].trim() : '');
  if (value.includes('')) throw new Error('Give ' + list.length + ' entries, one for every sentence, named "1" to "' + list.length + '".');
  const loose = list.map((sentence, i) => {
    const part = /unbacked/i.test(value[i]) ? partOf(sentence, value[i]) : null;
    // A small model can take the gap itself for a made-up fact. Taking it out would hide what's still missing.
    return part && !onlyGaps(part) ? { sentence, part } : null;
  });
  return {
    value: loose.filter(Boolean),
    shown: list.map((sentence, i) => loose[i] ? 'Not found: ' + (loose[i].part === sentence ? '' : '“' + loose[i].part + '” in: ') + sentence
      : /^no claim|unbacked/i.test(value[i]) ? 'No claim: ' + sentence : 'Found: ' + sentence + ' (' + value[i].slice(0, 80) + ')').join('\n')
  };
};

const readText = (brief, limit, required = '') => text => {
  const count = lines(brief.notes).length;
  const value = text.length > limit ? text.slice(0, limit).trimEnd() + '…' : text;
  const { unknown } = citations(value, count);
  if (unknown.length) {
    throw new Fixable(count ? 'It cites note ' + unknown[0] + ', which does not exist. Notes run from 1 to ' + count + '.'
      : 'It cites a numbered note, but there are no notes.', value);
  }
  if (required && !value.toLowerCase().includes(required.toLowerCase())) throw new Fixable('It leaves out the required phrase “' + required + '”.', value);
  if (text.length > limit) throw new Fixable('It was too long and had to be cut.', value);
  return { value };
};

export function usage(steps) {
  const sum = key => steps.reduce((n, s) => n + s[key], 0);
  const counted = steps.filter(s => s.calls);
  return {
    calls: sum('calls'), ms: sum('ms'), sent: sum('sent'), received: sum('received'),
    tokens: counted.length && counted.every(s => s.tokens)
      ? counted.reduce((t, s) => ({ in: t.in + s.tokens.in, out: t.out + s.tokens.out }), { in: 0, out: 0 }) : null
  };
}

const passed = checks => checks.filter(c => c.met).length;
// Two tries at a change, each checked, then one look for anything the notes don't say. The rest is for unusable replies.
export const changeCalls = 6;

// One call can't hold more sentences than this and stay reliable.
const lookLimit = 40;
const unseen = (sentences, unbacked) => !unbacked ? ['The fact check didn’t finish, so look out for anything your notes don’t say.']
  : sentences.length > lookLimit ? ['The fact check covers only the first ' + lookLimit + ' sentences. Compare the rest with your notes yourself.'] : [];

export async function runJob({ team, brief, who }, { runtime, signal, onStep }) {
  const { ask, trace } = caller({ runtime, signal, onStep, tries: team.retry ? 2 : 1, most: budget(team, who, brief.notes).most });
  const final = readText(brief, 5600, team.required), wanted = standards(team), noted = lines(brief.notes).length > 0;
  const attempt = async (promise, otherwise) => {
    try { return await promise; }
    catch (error) {
      if (signal.aborted) throw error;
      return otherwise(error);
    }
  };

  async function improve(side, writer, text, warnings) {
    if (!team.refine) return { text, checks: null, unbacked: null, warnings };
    // In something to send, anything the notes don't say is taken out. An answer is full of its own proposals, and the
    // check often mistakes those for claims. So an answer is looked up once, at the end, and what's found is only listed.
    const strict = team.form === 'message';
    const known = new Map(), given = told(team, brief) + '\n' + brief.notes;
    const guessed = sentence => { const money = guessedCurrency(sentence, given); return money ? [{ sentence, part: money.sign }] : []; };
    // Looks up each sentence once, so after a fix only the new ones are sent. Null means nobody looked.
    const look = async draft => {
      if (!noted) return null;
      const all = claims(draft).slice(0, lookLimit), fresh = all.filter(s => !known.has(s));
      const loose = fresh.length ? await attempt(ask({ side, name: 'Checker', kind: 'facts' }, prompts.facts(team, brief, fresh), readFacts(fresh)), () => null) : [];
      if (!loose) return null;
      fresh.forEach(s => known.set(s, [...loose.filter(l => l.sentence === s), ...guessed(s)]));
      return all.flatMap(s => known.get(s));
    };
    const inspect = async draft => {
      const [checks, unbacked] = await Promise.all([
        attempt(ask({ side, name: 'Checker', kind: 'check' }, prompts.check(wanted, brief, draft), readChecks(wanted)), () => null), strict ? look(draft) : null]);
      return { text: draft, checks, unbacked };
    };
    const keep = async (version, before) => {
      // Stopping during this last look keeps the text. It's finished, and nothing depends on what's found.
      const unbacked = strict ? version.unbacked : await look(version.text).catch(() => null), all = claims(version.text);
      if (noted) warnings.push(...unseen(all, unbacked));
      return { ...version, unbacked, warnings, ...all.length > lookLimit && { skipped: true }, ...before && { before } };
    };

    const first = await inspect(text);
    if (!first.checks) {
      warnings.push('The AI check didn’t finish, so nobody has compared this with your checks yet.');
      return keep(first);
    }
    const problems = wanted.flatMap((c, i) => first.checks[i].met ? [] : [c + (first.checks[i].why ? ' Problem: ' + first.checks[i].why : '')]);
    if (first.unbacked?.length) problems.push(prompts.takeOut(first.unbacked.map(u => u.part)));
    // A result that names its authors can't be judged blind, so that gets fixed too.
    const named = revealing(text, team.roles, brief);
    if (named) problems.push('It gives away how it was made by mentioning “' + named + '”. Write it as one person would.');
    if (!problems.length) return keep(first);
    const better = await attempt(ask({ side, name: writer, kind: 'revise' },
      prompts.revise(team, brief, text, problems, { keep: wanted.filter((_, i) => first.checks[i].met) }), final), () => null);
    const next = better && await inspect(better);
    // A fix can break something that already worked, so it has to leave fewer problems than it found. Adding claims the
    // notes don't support, or naming the authors, never pays for a better score.
    const invented = next?.unbacked && first.unbacked ? next.unbacked.length - first.unbacked.length : 0;
    const gain = next?.checks ? passed(next.checks) - passed(first.checks) - invented : 0, leak = better && revealing(better, team.roles, brief);
    const against = !better ? 'The revision didn’t finish' : !next.checks || first.unbacked && !next.unbacked ? 'A revision was tried, but checking it didn’t finish'
      : leak && !named ? 'A revision was tried but gave away who wrote it' : invented > 0 ? 'A revision was tried but added something your notes don’t say'
        : gain < (named && !leak ? 0 : 1) ? 'A revision was tried but didn’t come out better' : null;
    if (!against) return keep(next, { text, checks: first.checks, unbacked: first.unbacked, named });
    warnings.push(against + ', so the first version was kept.');
    return keep(first);
  }

  async function withTeam() {
    const warnings = [], missing = [], drafts = [];
    let jobs = team.roles.map(role => ({ role }));
    if (team.mode === 'swarm') {
      jobs = await attempt(ask({ side: 'team', name: 'Coordinator', kind: 'plan' }, prompts.route(team, brief), readJobs(team.roles)), () => {
        warnings.push('The coordinator’s plan couldn’t be used, so every specialist took part.');
        return jobs;
      });
    }
    const work = (job, previous) => attempt(
      ask({ side: 'team', name: job.role.name, kind: 'work' }, prompts.work(team, brief, job.role, job.focus, previous), readText(brief, 2000))
        .then(text => ({ name: job.role.name, text })),
      error => {
        missing.push(job.role.name);
        warnings.push(job.role.name + ' didn’t finish, so this was written without them. ' + error.message);
        return null;
      });
    if (team.mode === 'relay') {
      for (const job of jobs) {
        const draft = await work(job, drafts.at(-1));
        if (draft) drafts.push(draft);
      }
    } else {
      drafts.push(...(await Promise.all(jobs.map(job => work(job)))).filter(Boolean));
    }
    if (!drafts.length) throw new Problem('no-drafts', 'None of the specialists finished. ' + trace.findLast(s => s.kind === 'work')?.problem);
    const text = await ask({ side: 'team', name: 'Editor', kind: 'write' }, prompts.edit(team, brief, drafts, missing), final);
    return improve('team', 'Editor', text, warnings);
  }

  async function alone() {
    const text = await ask({ side: 'solo', name: 'One agent', kind: 'write' }, prompts.solo(team, brief), final);
    return improve('solo', 'One agent', text, []);
  }

  const sides = Object.fromEntries(workers[who].map(side => [side, side === 'team' ? withTeam() : alone()]));
  const settled = await Promise.allSettled(Object.values(sides));
  const entries = {}, problems = {};
  Object.keys(sides).forEach((side, i) => {
    const { status, value, reason } = settled[i];
    if (status === 'rejected') problems[side] = signal.aborted ? stopReason(signal, runtime.runMinutes) : reason.message;
    else {
      const steps = trace.filter(s => s.side === side);
      const last = steps.findLast(s => ['write', 'revise'].includes(s.kind) && s.output === value.text);
      entries[side] = {
        ...value, warnings: [...value.warnings, ...(last?.warnings ?? [])],
        flags: [...unfilled(value.text), ...worthChecking(value.text, brief.notes, told(team, brief), team.form)],
        reveals: revealing(value.text, team.roles, brief), usage: usage(steps)
      };
    }
  });
  const finished = Object.keys(entries).length;
  const status = finished === settled.length ? 'done' : finished ? 'partial' : signal.aborted ? 'stopped' : 'failed';
  return { status, entries, problems, trace };
}

// `earlier` holds what was asked for before, so nobody is told their own words aren't in the notes.
export async function reviseByRequest({ team, brief, text, request, earlier = [] }, { runtime, signal, onStep }) {
  const { ask, trace } = caller({ runtime, signal, onStep, tries: team.retry ? 2 : 1, most: changeCalls });
  const read = readText(brief, 5600, team.required), wanted = [...standards(team), 'It does everything the reader asked for: “' + request + '”'];
  const write = async problems => {
    const draft = await ask({ side: 'revise', name: 'Editor', kind: 'revise' }, prompts.revise(team, brief, text, problems, { fromPerson: true }), read);
    const { warnings } = trace.at(-1);
    let marks = null;
    if (team.refine) {
      // Stopping here keeps the text that's already written. It just goes unchecked.
      marks = await ask({ side: 'revise', name: 'Checker', kind: 'check' }, prompts.check(wanted, brief, draft), readChecks(wanted)).catch(() => null);
    }
    return { draft, warnings, checks: marks?.slice(0, -1) ?? null, asked: marks?.at(-1) ?? null };
  };
  let best = await write([request]);
  // The request comes first, so missing it earns one more try from the same starting text.
  if (best.asked && !best.asked.met) {
    const next = await write([request, 'The last try missed part of that request. ' + best.asked.why]).catch(() => null);
    if (next?.asked?.met) best = next;
  }
  const { draft, ...rest } = best, requests = [...earlier, request], sentences = team.refine && lines(brief.notes).length ? claims(draft) : [];
  // The person reads this next, so anything found is pointed out rather than rewritten behind their back.
  const unbacked = sentences.length
    ? await ask({ side: 'revise', name: 'Checker', kind: 'facts' }, prompts.facts(team, brief, sentences.slice(0, lookLimit), requests), readFacts(sentences.slice(0, lookLimit))).catch(() => null) : null;
  return { text: draft, ...rest, warnings: [...rest.warnings, ...sentences.length ? unseen(sentences, unbacked) : []], unbacked, flags: [...unfilled(draft), ...worthChecking(draft, brief.notes, told(team, brief, requests), team.form)], usage: usage(trace) };
}

// No model. Shows who would receive what, so a team can be checked for free.
export function rehearse({ team, brief }) {
  const notes = lines(brief.notes);
  const some = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const list = (...items) => items.filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const given = ['the goal', notes.length && some(notes.length, 'note')], checks = some(team.criteria.length, 'check');
  const steps = [];
  const add = (name, gets, does) => steps.push({ name, gets, does });
  if (team.mode === 'swarm') add('Coordinator', list(...given, 'the list of specialists'), 'Chooses who is needed. An AI may leave someone out. A rehearsal can’t predict that.');
  team.roles.forEach((role, i) => add(role.name, list(...given, team.mode === 'relay' && i && team.roles[i - 1].name + '’s draft'), role.task));
  add('Editor', list(...given, checks, team.lessons.length && some(team.lessons.length, 'lesson'), team.roles.length === 1 ? '1 draft' : 'up to ' + team.roles.length + ' drafts'), team.finish);
  if (team.refine) add('Checker', list(...given, checks, team.lessons.length && some(team.lessons.length, 'lesson'), 'the result'),
    'Marks each check as met or missed' + (notes.length && team.form === 'message' ? ', and looks for anything your notes don’t say' : '') + '. The editor gets one chance to fix what it finds.' +
      (notes.length && team.form !== 'message' ? ' At the end, the checker points out anything your notes don’t say.' : ''));
  add('You', 'the final result', 'Score it, choose it, or ask for a change.');
  return { steps };
}
