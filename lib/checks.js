// Evidence checks that need no AI. They point at sentences worth a second look.
// They compare numbers, not meaning, so a clean result is not proof.
import { lines } from './spec.js';

const spelled = Object.fromEntries(('zero one two three four five six seven eight nine ten eleven twelve ' +
  'thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty').split(' ').map((word, n) => [word, String(n)]));
Object.assign(spelled, { thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90', dozen: '12' });

const group = /\[\s*\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\s*\]/g;

function numbersIn(bracket) {
  const found = [];
  for (const part of bracket.slice(1, -1).split(/[,;]/)) {
    const [from, to = from] = part.split(/[–-]/).map(Number);
    for (let n = from; n <= Math.min(to, from + 40); n++) found.push(n);
  }
  return found;
}

export function citations(text, count) {
  const all = [...new Set([...text.matchAll(group)].flatMap(m => numbersIn(m[0])))];
  return { known: all.filter(n => n >= 1 && n <= count), unknown: all.filter(n => n < 1 || n > count) };
}

// A share such as "two thirds" or "one in nine" can't be checked by matching, so its words aren't read as amounts.
// "Two customers in nine" is a share, and "500 customers in 12 cities" isn't.
const small = '(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|\\d{1,3})';
const shares = new RegExp('\\b' + small + '[- ](?:halves|half|thirds?|quarters?|fifths?|tenths?)\\b|\\b' + small + ' in ' + small + '\\b(?! (?:minute|hour|day|week|month|year)s?\\b)|' +
  '\\b(?:one|two|three|four|five|six|seven|eight|nine|\\d)(?: \\p{L}+){1,2} in ' + small + '\\b(?! \\p{L}+s\\b)', 'giu');
// "Problem 1:" and "Step 2" are labels, not amounts.
const labels = /\b(?:problem|issue|action|step|option|phase|stage|priority)\s+\d{1,2}\b|\b(?:reason|idea|risk|theme|group|part|week|day)\s+\d{1,2}(?=\W*(?:[:–—]|$))/giu;
// "20,000", "20 000" and "20000" compare equal. So do "four" and "4", and "30%" and "30 percent".
function amounts(text) {
  const found = [];
  for (const m of text.replace(shares, ' ').replace(labels, ' ').matchAll(/(\d+(?:[ ,]\d{3})*(?:\.\d+)?)(\s*%|\s+per ?cent\b)?|([a-z]+)(?:-([a-z]+))?(\s+per ?cent\b)?/gi)) {
    const word = spelled[m[3]?.toLowerCase()], unit = spelled[m[4]?.toLowerCase()];
    if (m[1]) found.push({ value: Number(m[1].replace(/[ ,]/g, '')), percent: !!m[2], places: m[1].split('.')[1]?.length ?? 0, raw: m[1] + (m[2] ? '%' : '') });
    // "Forty-five" is one number. "Three-week" is still a three.
    else if (word) found.push({ value: Number(word) + (Number(word) >= 20 && unit < 10 ? Number(unit) : 0), percent: !!m[5], places: 0, raw: (Number(word) >= 20 && unit < 10 ? m[3] + '-' + m[4] : m[3]) + (m[5] ? ' percent' : '') });
  }
  return found;
}
// "One" is usually an article, not a claim about quantity.
const claimed = text => amounts(text).filter(a => !/^(?:one|zero)$/i.test(a.raw));

const rounds = (exact, { value, places }) => Math.abs(exact - value) <= 0.5 * 10 ** -places + 1e-9;
// "31%" follows from "62 of 200", and "60 unsold" from "140 of 200". Both numbers have to come from one note, or from
// notes the sentence cites together. With nothing cited, mixing notes would excuse almost any number.
// In "four evenings would cost 140", the four is a what-if, and the price in the note makes the 140 right.
function follows(claim, note, others) {
  const given = amounts(note).filter(a => a.value > 0), times = others.filter(a => !a.percent && a.value !== claim.value);
  return given.some((a, i) => {
    const rest = given.filter((_, j) => j !== i);
    if (claim.percent) return rest.some(b => a.value < b.value && [a.value / b.value, 1 - a.value / b.value].some(share => rounds(share * 100, claim)));
    return rest.some(b => a.value - b.value === claim.value || a.value + b.value === claim.value) || [...rest, ...times].some(b => a.value * b.value === claim.value) || times.some(b => a.value * claim.value === b.value);
  });
}
// A count isn't a percentage: "62 people" doesn't support "62%".
const states = (claim, text) => amounts(text).some(a => a.value === claim.value && (!claim.percent || a.percent));

function sentences(text) {
  // "They asked twice. [2]" should count the citation with the sentence before it.
  const joined = text.replace(/([.!?])((?:\s*\[[\d,;\s–-]+\])+)/g, '$2$1');
  const splitter = new Intl.Segmenter('en', { granularity: 'sentence' });
  return joined.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''))
    .flatMap(line => [...splitter.segment(line)].map(s => s.segment.trim())).filter(Boolean);
}

const list = items => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items.at(-1) : String(items[0]);
const clip = text => text.length > 180 ? text.slice(0, 177).trimEnd() + '…' : text;

export function worthChecking(text, notes, goal = '') {
  const sources = lines(notes);
  if (!sources.length) return [];
  const everything = [...sources, goal], flags = [];
  for (const sentence of sentences(text)) {
    const { known, unknown } = citations(sentence, sources.length);
    const plain = sentence.replace(group, ' ');
    const add = why => flags.push({ sentence: clip(sentence), why });
    if (unknown.length) {
      add('Cites note ' + list(unknown) + ', but there ' + (sources.length === 1 ? 'is only 1 note.' : 'are only ' + sources.length + ' notes.'));
      continue;
    }
    const chosen = known.map(n => sources[n - 1]), cited = chosen.join('\n');
    const label = (known.length > 1 ? 'notes ' : 'note ') + (known.length ? list(known) : '');
    const numbers = claimed(plain), backed = claim => everything.some(note => states(claim, note)) || (known.length ? [cited] : everything).some(text => follows(claim, text, numbers));
    const strange = [...new Set(numbers.filter(claim => !backed(claim) && (known.length || /\d/.test(claim.raw))).map(claim => '“' + claim.raw + '”'))];
    if (strange.length) {
      add(list(strange) + (strange.length > 1 ? ' aren’t in ' : ' isn’t in ') + (known.length ? label + ', or anywhere else in your notes' : 'your notes') + '.');
      continue;
    }
    // One number that does come from the cited note is enough to show the sentence is about it.
    if (!known.length || numbers.some(claim => states(claim, cited) || follows(claim, cited, numbers))) continue;
    // Small number words are everywhere, so "give it two weeks" doesn't have to come from a note.
    const elsewhere = numbers.filter(claim => claim.value > 10 || /\d/.test(claim.raw)).map(claim => [claim.raw, sources.findIndex(note => states(claim, note)) + 1]).find(([, n]) => n);
    if (elsewhere) add('“' + elsewhere[0] + '” is in note ' + elsewhere[1] + ', not ' + label + '.');
  }
  return flags;
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Verbs only. Words that are also plural nouns, such as "checks" and "reports", would catch plain text.
const says = '(?:warn(?:s|ed)|finds|found|sa(?:id|ys)|noted|suggest(?:s|ed)|recommend(?:s|ed)|flagged|argue[sd]|pointed|raise[sd]|identifie[sd]|reported|thinks|thought|believe[sd]|(?:dis)?agree[sd]?|' +
  'checked|conclude[sd]|propose[sd]|focuse[sd]|highlight(?:s|ed)|stress(?:es|ed)|prefer(?:s|red)|chose|picked|assigned)(?!\\p{L})';
const owns = '[’\']s (?:view|point|concern|draft|finding|focus|argument|case|advice|take|analysis|assessment|recommendation|input)s?(?!\\p{L})';
// "Skeptic" or "Cost checker" on its own line, or before a colon or a dash, can only be one of the team.
// Names that are also ordinary people or topics, such as "Supporter" or "Audience", count only when two of them do it.
const worker = name => /(?:er|or|ist|yst|ic|ian|scout|critic|expert)$/i.test(name) && !/(?:customer|user|member|visitor|teacher|owner|manager|partner|donor|sponsor|buyer|seller|volunteer|player|leader|supporter|neighbou?r|worker)$/i.test(name);

// A blind choice is only blind if the text doesn't say how it was made. This works by pattern, so it can miss some
// giveaways and suspect some plain text.
export function revealing(text, roles, brief) {
  const own = (brief.goal + '\n' + brief.notes).toLowerCase();
  const has = word => new RegExp('(?<!\\p{L})' + escape(word.toLowerCase()) + '(?!\\p{L})', 'u').test(own);
  const names = roles.map(r => r.name).filter(name => !has(name)), find = (pattern, flags = 'iu') => new RegExp(pattern, flags).exec(text);
  const headed = names.filter(name => find('^[^\\p{L}\\p{N}]*' + escape(name) + '[^\\p{L}\\p{N}\\n]*(?:[:–—-]|$)', 'imu'));
  if (headed.length > 1 || headed.some(worker)) return headed.find(worker) ?? headed[0];
  for (const name of names) {
    // "A supporter said they'd pay" is about anybody. "Supporter said" is about one of the team.
    const alone = '(?<!\\p{L})(?<!(?<!\\p{L})(?:an?|one|some|every|each|any|another|many|most)\\s)' + escape(name);
    if (find(alone + '\\s+' + says) || find(alone + owns) || find('(?<!\\p{L})according to (?:the )?' + escape(name) + '(?!\\p{L})') || find('(?<!\\p{L})(?:[Tt]he|[Oo]ur|[Pp]er)\\s+' + escape(name) + '(?!\\p{L})', 'u')) return name;
  }
  // "The specialists agree" gives it away. "Hire an electrical specialist" and "send the first draft" are advice.
  const process = find('(?<!\\p{L})(?:(?:the|both|all|these|two|three|four|five|other|earlier|previous) (?:of the |other )?(drafts)|(?:one|another|each|the other) (draft) ' + says +
    '|(?:the|our|both|all|other|two|three|four|five) (?:other |of the )?(specialists)|(?:the|one|each|another) (?:other )?(specialist|coordinator) ' + says + '|(multi-agent|single agent)|(?:the|other|both|all) (?:other )?(agents))(?!\\p{L})');
  return process && !has(process.slice(1).find(Boolean)) ? process[0] : null;
}
