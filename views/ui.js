// Small DOM helpers. Text always goes in as text, never as HTML.
import { noteNumber, withoutNotes } from '../lib/spec.js';

export function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && !/^(?:aria|data)-/.test(key)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(3).filter(c => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

export const button = (label, onclick, props) => el('button', { type: 'button', onclick, ...props }, label);
export const plural = (n, word, many = word + 's') => n + ' ' + (n === 1 ? word : many);
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function field(label, input, hint) {
  return el('label', { class: 'field' }, el('span', { class: 'name' }, label), hint && el('span', { class: 'hint' }, hint), input);
}

// Exactly one of several, with a visible selected state and arrow-key support from the browser.
export function choices(name, legend, options, selected, onchange, props) {
  return el('fieldset', { class: 'choices', ...props }, el('legend', null, legend), options.map(({ value, label, note, disabled }) =>
    el('label', { class: 'choice' }, el('input', { type: 'radio', name, value, checked: value === selected, disabled, onchange: () => onchange(value) }),
      el('span', { class: 'face' }, el('strong', null, label), note && el('span', null, note)))));
}

// Redraws part of the page and puts keyboard focus back on the same control.
export function keepFocus(box, redraw) {
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  const controls = () => [...box.querySelectorAll('input, select, textarea, button, summary')];
  const place = active && controls().indexOf(active);
  redraw();
  if (!active || active.isConnected) return;
  const same = node => node.tagName === active.tagName && node.name === active.name && node.value === active.value && node.textContent === active.textContent;
  (controls().find(same) ?? controls()[place])?.focus();
}

export class Offline extends Error {}

export async function api(method, path, body) {
  let response;
  try {
    response = await fetch('api/' + path, {
      method, headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined
    });
  } catch { throw new Offline('Swarm Studio isn’t running. Start it again with npm start, then retry.'); }
  if (!response.headers.get('content-type')?.includes('application/json')) throw Object.assign(new Offline('Swarm Studio isn’t running here.'), { hosted: true });
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value?.error ?? 'That didn’t work. Try again.'), { code: value?.code });
  return value;
}

const messages = document.getElementById('messages');
export function say(text, tone = 'ok') {
  const note = el('p', { class: 'message ' + tone }, text, button('Dismiss', () => note.remove(), { class: 'quiet' }));
  messages.replaceChildren(note);
  if (tone === 'ok') setTimeout(() => note.remove(), 8000);
}
export const complain = error => say(error.message, 'bad');

export const link = (text, href, props) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', ...props }, text);
// Where someone trying the online example can get the real thing.
export const project = 'https://github.com/shivamkpr/swarm-studio#install-and-run';

// Resolves true only when the main button is pressed.
export function ask({ title, body, yes, no = 'Cancel', danger }) {
  return new Promise(resolve => {
    const dialog = el('dialog', { 'aria-labelledby': 'dialog-title', onclose: () => { resolve(dialog.returnValue === 'yes'); dialog.remove(); } },
      el('h2', { id: 'dialog-title' }, title), [body].flat().map(text => el('p', null, text)),
      el('div', { class: 'row' }, button(yes, () => dialog.close('yes'), { class: danger ? 'danger' : 'primary' }), button(no, () => dialog.close('no'), { autofocus: danger })));
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function download(name, text) {
  const link = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const fileName = text => (text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'swarm-studio').slice(0, 48);
export const when = iso => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

// A decision opens with its answer, so a short first line is set large. "Dear Ms Osei," and "Subject: ..." aren't answers.
const greeting = /^(?:(?:subject|re|to|from|date)\s*:|(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b)|[,:]$/i;
const answers = line => line.length <= 220 && !greeting.test(withoutNotes(line));

// Results are plain text with "- " or "1. " lists and [1] citations. This keeps them readable.
export function prose(text) {
  const box = el('div', { class: 'prose' });
  let list = null;
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/);
    if (!line.trim()) list = null;
    else if (item) {
      const kind = item[1] ? 'OL' : 'UL';
      if (list?.tagName !== kind) box.append(list = el(kind, item[1] && { start: Number(item[1]) }));
      list.append(el('li', null, cited(item[2])));
    } else {
      list = null;
      box.append(el('p', { class: !box.hasChildNodes() && answers(line) && 'answer' }, cited(line)));
    }
  }
  return box;
}
const citation = new RegExp('(' + noteNumber.source + ')');
// Splitting on one group puts every note number at an odd place.
const cited = text => text.split(citation).map((part, i) => i % 2 ? el('span', { class: 'cite' }, part) : part);
