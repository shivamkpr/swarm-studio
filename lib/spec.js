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

export const max = { roles: 5, criteria: 5, lessons: 8, notes: 4500, noteLines: 32 };

export const lines = text => String(text ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);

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
  const { mode, roles, criteria } = input ?? {};
  const name = field(input?.name, 'The team name', 56);
  if (typeof mode !== 'string' || !Object.hasOwn(patterns, mode)) throw new Error('Choose how the team works together.');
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
    name, mode, roles: people,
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

// A step is one job for one agent. With retries on, a step can take a second call.
export function budget(team, compare) {
  const write = team.roles.length + 1 + (team.mode === 'swarm' ? 1 : 0);
  const usual = write + (team.refine ? 1 : 0) + (compare ? (team.refine ? 2 : 1) : 0);
  const steps = write + (team.refine ? 3 : 0) + (compare ? (team.refine ? 4 : 1) : 0);
  return { usual, most: steps * (team.retry ? 2 : 1) };
}
