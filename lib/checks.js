// Evidence checks that need no AI. They point at sentences worth a second look.
// They compare numbers, not meaning, so a clean result is not proof.
import { lines, noteNumber, withoutNotes } from './spec.js';

const spelled = Object.fromEntries(('zero one two three four five six seven eight nine ten eleven twelve ' +
  'thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty').split(' ').map((word, n) => [word, String(n)]));
Object.assign(spelled, { thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90', dozen: '12' });

function numbersIn(bracket) {
  const found = [];
  for (const part of bracket.slice(1, -1).split(/[,;]/)) {
    const [from, to = from] = part.split(/[–-]/).map(Number);
    for (let n = from; n <= Math.min(to, from + 40); n++) found.push(n);
  }
  return found;
}

export function citations(text, count) {
  const all = [...new Set([...text.matchAll(noteNumber)].flatMap(m => numbersIn(m[0])))];
  return { known: all.filter(n => n >= 1 && n <= count), unknown: all.filter(n => n < 1 || n > count) };
}

// A share such as "two thirds" or "one in nine" can't be checked by matching, so its words aren't read as amounts.
// "Two customers in nine" is a share, and "500 customers in 12 cities" isn't.
const small = '(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|\\d{1,3})';
const shares = new RegExp('\\b' + small + '[- ](?:halves|half|thirds?|quarters?|fifths?|tenths?)\\b|\\b' + small + ' in ' + small + '\\b(?! (?:minute|hour|day|week|month|year)s?\\b)|' +
  '\\b(?:one|two|three|four|five|six|seven|eight|nine|\\d)(?: \\p{L}+){1,2} in ' + small + '\\b(?! \\p{L}+s\\b)', 'giu');
// "Problem 1:" and "Step 2" are labels, not amounts.
const labels = /\b(?:problem|issue|action|step|option|phase|stage|priority)\s+\d{1,2}\b|\b(?:reason|idea|risk|theme|group|part|week|day)\s+\d{1,2}(?=\W*(?:[:–—]|$))/giu;
// "2:00 PM" and "14:00" are one time. Without am or pm, "2:00" can be in either half of the day, and so can the 6 in "6 to 8 pm".
const clock = /(?<![\d.:])(?:(\d{1,2})(?=\s?(?:[–-]|to|and|until)\s?\d{1,2}(?:[:.]\d{2})?\s?[ap]\.?m\b)|(\d{1,2})(?:[:.]([0-5]\d))?\s?([ap])\.?m\b|(\d{1,2}):([0-5]\d)(?![\d:]))/gi;
function minutesOfDay(hour, minute, half) {
  const at = hour % (half ? 12 : 24) * 60 + minute;
  if (half) return [/p/i.test(half) ? at + 720 : at];
  return hour > 12 || !hour ? [at] : [at, (at + 720) % 1440];
}
// "1 March", "March 1st" and the 1 in "1–19 March", "1, 12 and 19 March" or "Monday 1 to Friday 19 March" are one date.
// The 12 in "March 14, and 12 stalls" isn't one: only a list of three or more has a comma before its "and". Without that comma
// it could be either, so it's marked as a possible count. No month has more than 31 days, and that limit keeps long lists of
// numbers fast.
const month = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b';
const weekday = '(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?\\b', day = '(?:3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?';
const another = '(?:' + weekday + ',?\\s)?(?:the\\s)?' + day, listed = '(?:,\\s' + another + '){1,30}';
const days = day + '(?:(?:\\s?[–-]\\s?|\\s(?:to|until)\\s|(?:' + listed + ',?)?\\s(?:and|or|&)\\s)' + another + '){0,30}';
const dates = new RegExp('(?<![\\d.:,])(?:' + day + listed + '|' + days + ')(?:\\s(?:of\\s)?|-)' + month + '|\\b' + month + '\\.?\\s' + days + '(?!\\d|%|[.,:]\\d)', 'g');
// Does a note name this month? Then a number in it can be a day that the pattern above couldn't read, as in "March: 5/12/19".
const inMonth = (note, on) => (note.match(new RegExp('\\b' + month, 'gi')) ?? []).some(name => name.slice(0, 3).toLowerCase() === on.slice(-3).toLowerCase());

// "Friday 3 June" can't be right if the notes say "Saturday 13 June", and that hardly depends on the year. In "every Saturday,
// May 1 to 30" and "Mon/Wed/Fri, June 8 to 26" the weekday doesn't belong to the date after it.
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], months = 'JanFebMarAprMayJunJulAugSepOctNovDec';
const dated = new RegExp('(?<!\\b[Ee](?:very|ach)\\s(?:other\\s)?|' + weekday + '\\.?,?\\s?(?:to|thru|through|until|till|and|or|&|[/+–—-])?\\s?)\\b(' + weekday + ')(?:(?<!day)\\.)?,?\\s(?:the\\s)?(?:(' + day + ')\\s(?:of\\s)?(' + month + ')|(' + month + ')\\.?\\s(' + day + ')(?!\\d))' +
  '(?!,?\\s?(?:[–—-]|(?:to|thru|through|until|till|and|or)\\b|&)\\s?(?:the\\s)?(?:' + day + '\\b|' + month + ')|,\\s' + day + '(?:,|\\s(?:and|or|&)\\s))', 'g');
const onWeekdays = text => [...text.matchAll(dated)].map(([, name, before, monthAfter, monthBefore, after]) => ({
  falls: weekdays.findIndex(day => day.startsWith(name.slice(0, 3))), month: months.indexOf((monthAfter ?? monthBefore).slice(0, 3)) / 3, day: parseInt(before ?? after),
  raw: monthAfter ? before + ' ' + monthAfter : monthBefore + ' ' + after
}));
// A year later, a date is on another weekday. So a line about another year is left alone.
const otherYear = /(?<!\bthis )\byear|\b(?:19|20)\d\d\b/i;
// The weekdays a date can fall on, going by one that's known. The year isn't known, so this tries every year where the known
// date fits, and looks up to 300 days ahead of it and back, or to the end of that year.
function canFall(known, date) {
  const found = new Set(), on = days => (days + 4) % 7;
  const at = (year, { month, day }) => new Date(Date.UTC(year, month, day)).getUTCMonth() === month ? Date.UTC(year, month, day) / 864e5 : NaN;
  for (let year = 2001; year <= 2028; year++) {
    const from = at(year, known);
    if (on(from) === known.falls) for (const y of [year - 1, year, year + 1]) {
      const to = at(y, date);
      if (Math.abs(to - from) < 300 || y === year && to > from) found.add(on(to));
    }
  }
  return [...found].sort();
}
function wrongWeekday(text, known) {
  for (const date of otherYear.test(text) ? [] : onWeekdays(text)) {
    const right = known.map(k => canFall(k, date)).filter(days => days.length).sort((a, b) => a.length - b.length);
    if (right.length && !right.some(days => days.includes(date.falls))) return date.raw + ' is a ' + right[0].map(n => weekdays[n]).join(' or ');
  }
  return null;
}
// "20,000", "20 000" and "20000" compare equal. So do "four" and "4", and "30%" and "30 percent".
function amounts(text) {
  const found = [], rest = text.replace(shares, ' ').replace(labels, ' ').replace(clock, (raw, start, hour, minute = 0, half, plain, past = 0) => {
    const value = Number(start ?? hour ?? plain);
    found.push({ value, percent: false, places: 0, raw, at: minutesOfDay(value, Number(minute) + Number(past), half) });
    return ' ';
  }).replace(dates, raw => {
    const name = raw.match(month)[0], each = raw.match(/\d+/g);
    for (const [i, n] of each.entries()) found.push({ value: Number(n), percent: false, places: 0, raw: each.length > 1 ? n + ' ' + name : raw, on: Number(n) + name.slice(0, 3), count: i > 0 && !/^\d/.test(raw) });
    return ' ';
  });
  for (const m of rest.matchAll(/(\d+(?:[ ,]\d{3})*(?:\.\d+)?)(\s*%|\s+per ?cent\b)?|([a-z]+)(?:-([a-z]+))?(\s+per ?cent\b)?/gi)) {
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
// "90 minutes" follows from "10:20 to 11:50".
function follows(claim, note, others) {
  if (claim.at || claim.on) return false;
  const all = amounts(note), clocks = all.filter(a => a.at), given = all.filter(a => a.value > 0 && !a.at);
  const gaps = clocks.flatMap((a, i) => clocks.slice(i + 1).flatMap(b => a.at.flatMap(from => b.at.map(to => (to - from + 1440) % 1440))));
  if (!claim.percent && gaps.some(gap => gap === claim.value || gap === claim.value * 60)) return true;
  const times = others.filter(a => !a.percent && !a.at && !a.on && a.value !== claim.value);
  return given.some((a, i) => {
    const rest = given.filter((_, j) => j !== i);
    if (claim.percent) return rest.some(b => a.value < b.value && [a.value / b.value, 1 - a.value / b.value].some(share => rounds(share * 100, claim)));
    return rest.some(b => a.value - b.value === claim.value || a.value + b.value === claim.value) || [...rest, ...times].some(b => a.value * b.value === claim.value) || times.some(b => a.value * claim.value === b.value);
  });
}

function sentences(text) {
  // "They asked twice. [2]" should count the citation with the sentence before it. The question mark in "[who?] asks them"
  // doesn't end a sentence, so it's swapped for a character that has no meaning while the text is split.
  const joined = text.replace(new RegExp('([.!?])((?:\\s*' + noteNumber.source + ')+)', 'g'), '$2$1').replace(/\?(?=\])/g, '\uE000');
  const splitter = new Intl.Segmenter('en', { granularity: 'sentence' });
  return joined.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''))
    .flatMap(line => [...splitter.segment(line)].map(s => s.segment.replaceAll('\uE000', '?').trim())).filter(Boolean);
}

// "[Your name]" and "[who?]" say nothing that could be wrong. They're for the person to fill in.
export const onlyGaps = text => !/[\p{L}\p{N}]/u.test(text.replace(/\[[^\]]*\]/g, ''));
// What an AI should compare with the notes. "Dear all," can't be wrong either.
const empty = text => /^[^.!?]{1,60},$/.test(text) || onlyGaps(text);
export const claims = text => [...new Set(sentences(text).map(withoutNotes))].filter(s => !empty(s));

// "$24" is a guess if nothing says what money the 24 is in.
const money = { $: 'dollars?|bucks|usd|cad|aud|nzd|sgd|hkd|pesos?|mxn', '€': 'euros?|eur', '£': 'pounds?|quid|sterling|gbp', '¥': 'yen|jpy|yuan|cny|rmb', '₹': 'rupees?|inr|rs' };
export function guessedCurrency(text, given) {
  for (const [amount, before, after] of text.matchAll(/(\p{Sc})\s?\d(?:[\d.,]*\d)?|\d(?:[\d.,]*\d)?\s?(\p{Sc})/gu)) {
    const sign = before ?? after;
    if (!given.includes(sign) && !(money[sign] && new RegExp('\\b(?:' + money[sign] + ')\\b', 'i').test(given))) return { sign, amount };
  }
  return null;
}
// "[Your name]" and "[date]", but not "[3]" or a link.
export const unfilled = text => [...new Set(text.match(/\[(?=[^\]\n]*\p{L}{2})[^\]\n]{2,60}\](?!\()/gu))].map(gap => ({ sentence: gap, why: 'Fill this in before you use it.' }));

const list = items => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items.at(-1) : String(items[0]);
const clip = text => text.length > 180 ? text.slice(0, 177).trimEnd() + '…' : text;

export function worthChecking(text, notes, goal = '', form = 'answer') {
  const sources = lines(notes);
  if (!sources.length) return [];
  const everything = [...sources, goal], given = new Set(everything.flatMap(note => amounts(note).map(a => a.on)).filter(Boolean));
  const anchors = otherYear.test(goal) || /\bnext year/i.test([...sources, text].join('\n')) ? [] : everything.join('\n').split('\n').filter(line => !otherYear.test(line)).flatMap(onWeekdays);
  // A count isn't a percentage: "62 people" doesn't support "62%". And "at 10" doesn't support "10:20". "12 parents" doesn't
  // support "12 March" either, unless your notes never name a month. Then it could be "the 12th".
  const states = (claim, note) => amounts(note).some(a => claim.at && a.at ? claim.at.some(time => a.at.includes(time))
    : claim.on && given.size ? a.on === claim.on || !a.on && !a.at && !a.percent && a.value === claim.value && (claim.count || inMonth(note, claim.on)) : a.value === claim.value && (!claim.percent || a.percent) && !(claim.at?.[0] % 60));
  const wrongNumber = (sentence, plain) => {
    const { known, unknown } = citations(sentence, sources.length);
    if (unknown.length) return 'Cites note ' + list(unknown) + ', but there ' + (sources.length === 1 ? 'is only 1 note.' : 'are only ' + sources.length + ' notes.');
    const chosen = known.map(n => sources[n - 1]), cited = chosen.join('\n');
    const label = (known.length > 1 ? 'notes ' : 'note ') + (known.length ? list(known) : '');
    // A plan sets dates of its own, so in an answer a date that isn't in the notes is no mistake. In something to send it is.
    const numbers = claimed(plain).filter(a => !a.on || form === 'message' || given.has(a.on)), backed = claim => everything.some(note => states(claim, note)) || (known.length ? [cited] : everything).some(text => follows(claim, text, numbers));
    const strange = [...new Set(numbers.filter(claim => !backed(claim) && (known.length || /\d/.test(claim.raw))).map(claim => '“' + claim.raw + '”'))];
    if (strange.length) return list(strange) + (strange.length > 1 ? ' aren’t in ' : ' isn’t in ') + (known.length ? label + ', or anywhere else in your notes' : 'your notes') + '.';
    const guess = guessedCurrency(plain, everything.join('\n'));
    if (guess) return 'The “' + guess.sign + '” in “' + guess.amount + '” isn’t in your notes.';
    // One number that does come from the cited note is enough to show the sentence is about it.
    if (!known.length || numbers.some(claim => states(claim, cited) || follows(claim, cited, numbers))) return null;
    // Small number words are everywhere, so "give it two weeks" doesn't have to come from a note.
    const elsewhere = numbers.filter(claim => claim.value > 10 || /\d/.test(claim.raw)).map(claim => [claim.raw, sources.findIndex(note => states(claim, note)) + 1]).find(([, n]) => n);
    return elsewhere && '“' + elsewhere[0] + '” is in note ' + elsewhere[1] + ', not ' + label + '.';
  };
  return sentences(text).flatMap(sentence => {
    const plain = sentence.replace(noteNumber, ' '), off = wrongWeekday(plain, anchors);
    const why = [off && 'Going by the dates you gave, ' + off + '.', wrongNumber(sentence, plain)].filter(Boolean).join(' ');
    return why ? [{ sentence: clip(sentence), why }] : [];
  });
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
