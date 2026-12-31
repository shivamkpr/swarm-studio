// Five invented jobs, each done by a team and by one agent.
//   npm run scenario -- --model=NAME       NAME is a model you have in Ollama on this computer. The jobs are messages from a
//                                          product manager, all written by the same team.
//                                          Add --jobs=decisions for five decisions, each made by the template that fits it.
// It chooses nothing for you. When the runs finish, open the address it prints and pick the better result of each pair.
// Your own teams and record aren't touched. Everything is kept in a folder of its own and deleted when you stop it, unless
// you name one with --home=FOLDER.
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { templates } from '../lib/templates.js';
import { studio } from '../server.js';

const option = name => process.argv.slice(2).find(a => a.startsWith('--' + name + '='))?.slice(name.length + 3);
const model = option('model');
if (!model) {
  console.error('Name a model you have, such as: npm run scenario -- --model=gemma4:e4b');
  process.exit(1);
}
const home = option('home') ?? await mkdtemp(join(tmpdir(), 'swarm-scenario-'));
const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const read = async name => JSON.parse(await readFile(new URL('./' + name, import.meta.url), 'utf8'));
// The decisions are the ones behind the sentences called "Decisions, unseen", so their goals and notes are kept there.
const jobs = option('jobs') === 'decisions' ? (await read('evidence-cases.json')).filter(group => group.team) : await read('scenario.json');
const { server, quit } = studio({ home });

let ending;
const end = code => ending ??= quit().then(() => option('home') || rm(home, { recursive: true, force: true })).then(() => process.exit(code));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => end(0));

try {
  server.listen(Number(process.env.PORT ?? 4318), '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const api = async (method, path, body) => {
    const response = await fetch(origin + '/api/' + path, { method, headers: { origin, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error);
    return value;
  };
  const teams = Object.fromEntries(templates.map(t => [t.id, t.team]));
  let unfinished = 0;
  for (const [i, { team = 'message', goal, notes }] of jobs.entries()) {
    console.log((i + 1) + ' of ' + jobs.length + '  ' + goal);
    // The team it sends back is the saved one, so every job that team does counts towards the same record.
    ({ team: teams[team] } = await api('POST', 'run', { team: teams[team], brief: { goal, notes: notes.join('\n') }, who: 'both', runtime: 'ollama', model }));
    let job;
    do {
      await new Promise(resolve => setTimeout(resolve, 1000));
      job = await api('GET', 'job');
    } while (job.status === 'working');
    const { outcome } = job.result ?? {};
    if (outcome !== 'done') unfinished++;
    console.log('        ' + (outcome === 'done' ? 'both finished' : outcome === 'partial' ? 'only one side finished' : 'didn’t finish') + ' in ' + clock(job.seconds) + ', with ' + job.used + ' calls');
  }
  console.log('\nReady' + (unfinished ? ', but ' + unfinished + ' can’t be compared' : '') + '. Choose at ' + origin + '/#/record\nPress Ctrl+C when you’re done.');
} catch (error) {
  if (!ending) console.error(error.message);
  await end(1);
}
