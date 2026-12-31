// Team and brief rules. Shared by the server and the browser, so no Node APIs here.

export const patterns = {
  swarm: {
    name: 'Coordinator picks',
    hint: 'A coordinator chooses who the job needs and gives each one a focus. They work at the same time, then the editor writes one result.'
  },
  parallel: {
    name: 'Everyone at once',
    hint: 'Every specialist works from the same goal and notes without seeing the others. The editor reads all of them.'
  },
  relay: {
    name: 'One after another',
    hint: 'Each specialist builds on the one before. Good when steps depend on each other. A weak start can mislead the rest.'
  }
};

// What comes out: an answer for the person who asked, or a text that someone else will read.
export const forms = {
  answer: { name: 'An answer or a plan', hint: 'It starts with the answer, then gives the reasons and what’s still uncertain.' },
  message: { name: 'Something to send', hint: 'It reads like the email, letter or post you ask for, with gaps such as [date] for anything you left out.' }
};

export const max = { roles: 5, criteria: 5, lessons: 8, notes: 4500, noteLines: 32 };

export const lines = text => String(text ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);

// Note numbers, such as [2] or [1, 3]. A year like [2026] and a gap like [your name] aren't note numbers.
export const noteNumber = /\[\s*\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\s*\]/g;

// Note numbers help while you check a result. They have no place in the email it becomes.
export function withoutNotes(text) {
  const one = noteNumber.source, several = one + '(?:(?:[ \\t]*,|[ \\t]+and)?[ \\t]*' + one + ')*';
  return text.replace(new RegExp('[ \\t]*\\((?:see |from |notes? )?' + several + '\\)', 'gi'), '')
    .replace(new RegExp('^([ \\t]*(?:(?:[-*•]|\\d+[.)])[ \\t]+)?)' + several + '[ \\t]*', 'gm'), '$1')
    .replace(new RegExp('[ \\t]*' + several, 'g'), '').trim();
}

export const wordCount = text => withoutNotes(text).split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;

function field(value, label, limit, optional = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text && !optional) throw new Error(label + ' is missing.');
  if (text.length > limit) throw new Error(label + ' is too long. Use at most ' + limit + ' characters.');
  return text;
}

export function validateBrief(input) {
  const goal = field(input?.goal, 'The goal', 640);
  const notes = field(input?.notes, 'Notes', max.notes, true);
  if (lines(notes).length > max.noteLines) throw new Error('Use at most ' + max.noteLines + ' lines of notes.');
  return { goal, notes };
}

export function validateTeam(input) {
  const { mode, roles, criteria, form = 'answer' } = input ?? {};
  const name = field(input?.name, 'The team name', 56);
  if (typeof mode !== 'string' || !Object.hasOwn(patterns, mode)) throw new Error('Choose how the team works together.');
  if (typeof form !== 'string' || !Object.hasOwn(forms, form)) throw new Error('Choose an answer or something to send.');
  if (!Array.isArray(roles) || !roles.length || roles.length > max.roles) throw new Error('Add 1 to ' + max.roles + ' specialists.');
  const people = roles.map((role, i) => ({
    name: field(role?.name, 'The name of specialist ' + (i + 1), 42),
    task: field(role?.task, 'The assignment for specialist ' + (i + 1), 480)
  }));
  const names = new Set(people.map(p => p.name.toLowerCase()));
  if (names.size !== people.length) throw new Error('Give each specialist a different name.');
  if (names.has('coordinator') || names.has('editor')) throw new Error('Coordinator and Editor are already on every team. Use another name.');
  if (!Array.isArray(criteria) || !criteria.length || criteria.length > max.criteria) {
    throw new Error('Write 1 to ' + max.criteria + ' checks for what a good result looks like.');
  }
  const lessons = Array.isArray(input.lessons) ? input.lessons : [];
  if (lessons.length > max.lessons) throw new Error('Keep at most ' + max.lessons + ' lessons. Remove one first.');
  return {
    name, mode, form, roles: people,
    finish: field(input.finish, 'What the editor should deliver', 480),
    criteria: criteria.map((text, i) => field(text, 'Check ' + (i + 1), 140)),
    required: field(input.required, 'The required phrase', 80, true),
    retry: input.retry !== false,
    refine: input.refine !== false,
    lessons: lessons.map(lesson => ({
      text: field(lesson?.text, 'A lesson', 240),
      run: /^[\w-]{8,40}$/.test(lesson?.run ?? '') ? lesson.run : null,
      at: Number.isFinite(Date.parse(lesson?.at)) ? new Date(lesson.at).toISOString() : null
    }))
  };
}

// Files exported by version 0.1 kept the goal and notes inside the team and had no checks.
export function readTeamFile(input) {
  const old = input && !input.criteria && typeof input.goal === 'string';
  const team = validateTeam(old ? { ...input, criteria: [String(input.finish ?? '').slice(0, 140)] } : input);
  return { team, brief: old ? validateBrief(input) : null };
}

export const sameTeam = (a, b) => JSON.stringify(validateTeam(a)) === JSON.stringify(validateTeam(b));

// What the AI check looks for: the person's own checks, then the lessons learned so far.
export const standards = team => [...team.criteria, ...team.lessons.map(l => l.text)];

// Everything the user told the team outside the notes. None of it was made up by an AI.
export const told = (team, brief, requests = []) => [brief.goal, team.required, ...team.lessons.map(l => l.text), ...requests].filter(Boolean).join('\n');

// Who does the job: both, so they can be compared, or only one of them.
export const workers = { both: ['team', 'solo'], team: ['team'], solo: ['solo'] };

// A step is one job for one agent. With retries on, a step can take a second call.
export function budget(team, who, notes) {
  const write = team.roles.length + 1 + (team.mode === 'swarm' ? 1 : 0);
  // A result is marked against the checks, and compared with the notes if there are any. After a fix it's marked again.
  // Only something to send is compared again too, because an answer is compared once, at the end.
  const look = !team.refine ? 0 : lines(notes).length ? 2 : 1, fix = !team.refine ? 0 : team.form === 'message' ? 1 + look : 2;
  const usual = workers[who].reduce((n, side) => n + (side === 'team' ? write : 1) + look, 0);
  return { usual, most: (usual + workers[who].length * fix) * (team.retry ? 2 : 1) };
}
