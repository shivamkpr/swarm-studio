// What the kept choices add up to.

// How strongly clear choices argue against a coin flip. It stays honest when it is checked after every choice:
// someone with no real preference has at most a 1 in 20 chance of ever seeing it reach 20.
export function evidence(wins, losses) {
  const logs = n => Array.from({ length: n }, (_, i) => Math.log(i + 1)).reduce((a, b) => a + b, 0);
  return Math.exp((wins + losses) * Math.LN2 + logs(wins) + logs(losses) - logs(wins + losses + 1));
}

export const enough = 5;
const convincing = 20;

// `alone` means there's no sign so far that the team earns its extra calls.
export function verdict({ team, solo, tie = 0, neither = 0 }) {
  const total = team + solo + tie + neither, clear = team + solo, more = enough - total;
  if (more > 0) return { code: 'early', text: 'Not enough evidence yet. ' + (more === 1 ? 'One more comparison' : more + ' more comparisons') + ' before this says anything.' };
  if (neither * 2 >= total) return { code: 'weak', text: 'Neither result was good enough in ' + neither + ' of ' + total + ' comparisons. Better notes or checks may help more than a different team.' };
  // A tie is an answer too: if you can't tell them apart, the cheaper one will do.
  if (tie * 2 >= total) return { code: 'same', alone: true, text: 'You saw no real difference in ' + tie + ' of ' + total + ' comparisons. One agent is probably enough here.' };
  if ((tie + neither) * 2 >= total) return { code: 'unclear', text: 'Most comparisons had no clear winner: ' + tie + ' ties, and ' + neither + ' where neither was good enough.' };
  const ahead = team > solo ? 'the team' : 'one agent', most = Math.max(team, solo);
  if (evidence(team, solo) >= convincing) return { code: team > solo ? 'team' : 'solo', alone: solo > team, text: 'You clearly prefer ' + ahead + ' on these jobs.' };
  if (clear >= 4 && most / clear >= 0.7) return { code: 'leaning', alone: solo > team, text: 'You’re leaning towards ' + ahead + ', with ' + most + ' of ' + clear + ' clear choices. That could still be luck.' };
  return { code: 'close', text: 'Too close to call so far.' };
}

const average = numbers => numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
const share = scores => average((scores ?? []).filter(n => n !== null));

// Only judged, fully blind comparisons count. The rest are listed as left out.
export function trackRecord(runs, current) {
  const compared = runs.filter(r => r.compare && r.judged && r.entries.team && r.entries.solo);
  const counted = compared.filter(r => r.judged.blind);
  const tally = list => {
    const count = choice => list.filter(r => r.judged.choice === choice).length;
    return {
      total: list.length, team: count('team'), solo: count('solo'), tie: count('tie'), neither: count('neither'),
      teamScore: average(list.map(r => share(r.judged.scores.team)).filter(n => n !== null)),
      soloScore: average(list.map(r => share(r.judged.scores.solo)).filter(n => n !== null))
    };
  };
  const of = version => tally(counted.filter(r => r.team.version === version));
  const versions = [...new Set(counted.map(r => r.team.version))].sort((a, b) => a - b).map(version => ({ version, ...of(version) }));
  const all = tally(counted), now = of(current);
  // Once the current version has enough of its own evidence, older versions stop counting towards the verdict.
  const own = now.total >= enough, mixed = versions.some(v => v.version !== current);
  return {
    ...all, versions, verdict: verdict(own ? now : all), leftOut: compared.length - counted.length,
    calls: average(counted.map(r => r.entries.team.usage.calls / r.entries.solo.usage.calls).filter(Number.isFinite)),
    basis: !mixed ? null : own ? 'Based on version ' + current + ' only.'
      : 'Based on every version. Version ' + current + (now.total ? ' has ' + now.total + (now.total === 1 ? ' comparison' : ' comparisons') + ' so far.' : ' hasn’t been compared yet.')
  };
}
