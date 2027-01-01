import { API_URL } from './config.js';
import { START, END, addDays, dayNo, target, weekday, dayOf, clampDay, summarize, byTime, merge } from './rules.js';

/* ---------- Lagring i telefonen och synk ---------- */
const KEY = /^[0-9a-f]{64}$/;
const disk = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('pushups.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pushups.' + k, JSON.stringify(v)); } catch { /* privat läge */ } },
};
let key = null, data = null, outbox = [], problem = '', syncing = false, fetched = null;

function readKey() {
  // Delen efter # skickas aldrig till någon webbserver. Den får ligga kvar i
  // adressen, annars tappas den när sidan sparas på hemskärmen.
  const hash = location.hash.slice(1), saved = disk.get('key', null);
  key = KEY.test(hash) ? hash : saved;
  if (key !== saved) { disk.set('key', key); disk.set('data', null); disk.set('outbox', []); }
  data = disk.get('data', null);
  outbox = disk.get('outbox', []);
}

async function call(op) {
  const res = await fetch(API_URL, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...op, key }),
    signal: AbortSignal.timeout(30000),
  });
  return res.json();
}

/** Skickar köade ändringar i ordning, en åt gången, och hämtar senaste läget. */
async function sync() {
  if (syncing || !key) return;
  syncing = true; problem = '';
  let first = true;
  try {
    while (first || outbox.length) {
      first = false;
      const op = outbox[0] || { action: 'load' };
      const sentWith = key;
      const res = await call(op);
      if (sentWith !== key) continue;
      if (res.ok) { data = { me: res.me, players: res.players, entries: res.entries }; fetched = new Date(); }
      else if (res.error === 'nekad') { problem = 'nekad'; break; }
      else if (res.error === 'upptagen' || res.error === 'fel') throw new Error(res.error);
      else toast('Det gick inte att spara: ' + res.error + '.');
      if (op.action !== 'load') { outbox.shift(); disk.set('outbox', outbox); }
      disk.set('data', data);
    }
  } catch { problem = 'offline'; }
  syncing = false;
  refresh();
}

/** Ritar om, men aldrig mitt i att någon skriver. Då stängs tangentbordet. */
const state = () => JSON.stringify([key, data, outbox, problem, dayOf(new Date())]);
let shown = '';
function refresh() {
  if (state() === shown) return;
  const el = document.activeElement;
  if (el?.tagName !== 'INPUT' || !$('view').contains(el)) return render();
  el.addEventListener('blur', () => setTimeout(refresh, 400), { once: true });
}

function send(op) {
  outbox.push(op); disk.set('outbox', outbox);
  render(); sync();
}

/* ---------- Hjälpare ---------- */
const SVG = 'http://www.w3.org/2000/svg';
function fill(el, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || (v === false && k !== 'aria-pressed')) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true && k !== 'aria-pressed' ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const h = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
const s = (tag, props, ...kids) => fill(document.createElementNS(SVG, tag), props, kids);
const $ = id => document.getElementById(id);
const num = n => Math.round(n).toLocaleString('sv-SE');
const nice = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('sv-SE', { timeZone: 'UTC', ...o });
const long = d => nice(d, { weekday: 'long', day: 'numeric', month: 'long' });
const short = d => nice(d, { day: 'numeric', month: 'short' }).replace('.', '');
const cap = t => t[0].toUpperCase() + t.slice(1);
const clock = iso => new Date(iso).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const NAME = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 -]{0,19}$/, UNNAMED = /^Spelare \d$/;
const nameProblem = name => (NAME.test(name) && !UNNAMED.test(name) ? '' : 'Skriv ett namn med bokstäver, högst 20 tecken.');
const ICONS = {
  idag: 'M5 5v14M9.5 5v14M14 5v14M18.5 5v14M2.5 15.5l19-7',
  kalender: 'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5zM3.5 10.5h17M8 3v4M16 3v4',
  insikter: 'M4 20h16M6.5 16v-5M12 16V4.5M17.5 16V8.5',
  val: 'M4 7.5h9M18.5 7.5H20M4 16.5h1.5M11 16.5h9M13 7.5a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0-5.5 0M5.5 16.5a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0-5.5 0',
  stang: 'M6 6l12 12M18 6L6 18', bak: 'M14.5 6l-6 6 6 6', fram: 'M9.5 6l6 6-6 6', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
};
const icon = name => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));
const plural = (n, one, many) => num(n) + ' ' + (n === 1 ? one : many);

let toastTimer;
function toast(text, label, action) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(h('span', {}, text), ...(label ? [h('button', { onclick: () => { $('toast').replaceChildren(); action(); } }, label)] : []));
  toastTimer = setTimeout(() => $('toast').replaceChildren(), 6000);
}

/* ---------- Vyernas tillstånd ---------- */
let page = 'idag', day = null, amount = null, otherDay = false;
let lastSubmit = 0;
let calPlayer = null, calMonth = null, calDay = null, drawn = null;

function model() {
  const today = dayOf(new Date());
  const entries = merge(data.entries, outbox, data.me);
  const players = [...data.players].sort((a, b) => (b.id === data.me) - (a.id === data.me)).map(p => {
    const own = entries.filter(e => e.player === p.id);
    const renamed = p.id === data.me && outbox.findLast(o => o.action === 'rename');
    return { ...p, name: renamed ? renamed.name : p.name, cls: p.id === '1' ? 'p1' : 'p2', entries: own, sum: summarize(own, today) };
  });
  return { today, current: clampDay(today), players, me: players[0] };
}

/** Färgfältet överst, i samma färg som den person vyn handlar om. */
const field = (cls, ...kids) => h('header', { class: 'field ' + cls }, kids);
const big = (n, text) => h('p', { class: 'big' }, h('strong', {}, num(n)), ' ', h('span', {}, text));
const below = (...kids) => h('div', { class: 'page' }, kids);
const label = el => el && (el.getAttribute('aria-label') || el.textContent);

function show(...kids) {
  // Samma knapp ska behålla fokus när vyn ritas om, annars tappar tangentbordet bort sig.
  const view = $('view'), old = view.contains(document.activeElement) && label(document.activeElement);
  view.replaceChildren(...kids);
  if (old) [...view.querySelectorAll('button, .plot')].find(b => label(b) === old)?.focus({ preventScroll: true });
  const top = view.querySelector('.field');
  $('bar').className = top.className.replace(/field|whole/g, '').trim();
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(top).backgroundColor;
}

function render() {
  const nav = $('nav');
  shown = state();
  nav.hidden = true;
  if (!key || problem === 'nekad') return show(whole('p1', 'Pushups 2027', key ? 'Länken gäller inte längre. Öppna din nya personliga länk.' : 'Öppna sidan med din personliga länk. Du behöver bara göra det en gång på den här telefonen.'));
  if (!data) return show(whole('p1', 'Pushups 2027', problem ? 'Ingen kontakt med kalkylarket.' : 'Hämtar …', problem && h('button', { class: 'go', onclick: retry }, 'Försök igen')));
  const m = model();
  if (UNNAMED.test(m.me.name)) return show(...welcome(m));
  if (m.today < START) return show(whole(m.me.cls, 'Pushups 2027', 'Utmaningen börjar 1 januari med 50 pushups.'));
  nav.hidden = false;
  nav.replaceChildren(...[['idag', 'Idag'], ['kalender', 'Kalender'], ['insikter', 'Insikter']].map(([id, name]) =>
    h('button', { 'aria-current': page === id && 'page', onclick: () => { page = id; render(); scrollTo(0, 0); } }, icon(id), name)));
  show(...{ idag: home, kalender: calendar, insikter: insights }[page](m));
}
const retry = () => { problem = ''; render(); sync(); };

function whole(cls, title, text, extra) {
  return h('header', { class: 'field whole ' + cls }, h('h1', {}, title), h('p', {}, text), extra);
}

function welcome(m) {
  const input = h('input', { class: 'input', id: 'name', maxlength: 20, autocomplete: 'given-name' });
  const error = h('p', { class: 'error small', role: 'alert' });
  const save = () => {
    const name = input.value.trim();
    error.textContent = nameProblem(name);
    if (!error.textContent) { input.blur(); send({ action: 'rename', name }); }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  return [field(m.me.cls, h('h1', {}, 'Vad heter du?'), h('p', { class: 'soft' }, `Namnet syns för er båda. Din färg är ${m.me.cls === 'p1' ? 'blå' : 'orange'}.`)),
    below(h('label', { for: 'name' }, 'Namn'), input, error, h('button', { class: 'go', onclick: save }, 'Spara namn'))];
}

/* ---------- Inställningar ---------- */
function openSettings() {
  const { me } = model(), sheet = $('sheet');
  const input = h('input', { class: 'input', id: 'rename', maxlength: 20, autocomplete: 'given-name' });
  input.value = me.name;
  const error = h('p', { class: 'error small', role: 'alert' });
  const save = () => {
    const name = input.value.trim();
    error.textContent = nameProblem(name);
    if (error.textContent) return;
    sheet.close();
    if (name !== me.name) { send({ action: 'rename', name }); toast('Namnet är ändrat till ' + name + '.'); }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  sheet.replaceChildren(
    h('div', { class: 'top' }, h('h1', { id: 'sheet-title', tabindex: -1, autofocus: true }, 'Inställningar'), h('button', { class: 'icon', 'aria-label': 'Stäng', onclick: () => sheet.close() }, icon('stang'))),
    h('section', {}, h('label', { for: 'rename' }, 'Ditt namn'), input, error, h('button', { class: 'go quiet', onclick: save }, 'Spara namn')),
    h('section', {}, h('h2', {}, 'Så räknas det'), h('ul', { class: 'rules small' }, [
      'Målet var 50 den 1 januari och ökar med en pushup varje dag. Den 31 december är det 414.',
      'Når du inte dagens mål blir resten en skuld när dagen är slut.',
      'Allt du gör över målet en senare dag betalar den äldsta skulden först.',
      'Du kan inte jobba i förväg. Extra pushups sparas inte till kommande dagar.',
      'Glömde du regga? Lägg in det i efterhand på rätt dag.'].map(t => h('li', {}, t)))),
    h('section', {}, h('h2', {}, 'Widget'), h('p', { class: 'soft small' }, 'Regga direkt från hemskärmen på iPhone.'), h('a', { class: 'go quiet', href: 'widget.html' }, 'Skaffa widgeten')),
    h('p', { class: 'soft small note' }, fetched ? 'Hämtat från kalkylarket kl. ' + clock(fetched) + '.' : 'Ingen kontakt med kalkylarket sedan sidan öppnades.'));
  sheet.showModal();
}

/* ---------- Idag ---------- */
function tally(done, goal, before) {
  // Ett streck per pushup, det femte korsar gruppen. Krymper när målet växer.
  const groups = Math.ceil(goal / 5), cols = goal <= 105 ? 7 : goal <= 200 ? 10 : 14;
  const W = 42, H = 42, rows = Math.ceil(groups / cols);
  const svg = s('svg', { class: 'tally', viewBox: `0 0 ${cols * W - 9} ${rows * H - 9}`, role: 'img', 'aria-label': `${done} av ${goal} gjorda` });
  const mark = i => {
    const g = Math.floor(i / 5), x = (g % cols) * W, y = Math.floor(g / cols) * H + 2, n = i % 5;
    return n < 4 ? `M${x + 6 + n * 7} ${y}v29` : `M${x + 2} ${y + 21}l29 -13`;
  };
  const range = (from, to) => { let d = ''; for (let i = from; i < to; i++) d += mark(i); return d; };
  const now = Math.min(done, goal), old = Math.min(before, now);
  svg.append(s('path', { class: 'off', d: range(now > old ? old : now, goal) }), s('path', { d: range(0, old) }));
  // De nya dras ett i taget, så att man ser vad som just lades till.
  for (let i = old; i < now; i++) {
    const p = s('path', { class: 'new', d: mark(i), pathLength: 1 });
    p.style.animationDelay = Math.round((i - old) * Math.min(28, 1100 / (now - old))) + 'ms';
    svg.append(p);
  }
  return svg;
}

/** Ett tryck ger ett steg, håll inne för att stega snabbt. */
function stepper(name, sign, step) {
  let timer, held = false;
  const run = () => { if (!b.isConnected) return; held = true; step(); timer = setTimeout(run, 70); };
  const stop = () => clearTimeout(timer);
  const b = h('button', { 'aria-label': name, onclick: () => { if (!held) step(); held = false; },
    onpointerdown: () => { held = false; stop(); timer = setTimeout(run, 450); },
    onpointerup: stop, onpointerleave: stop, onpointercancel: stop, oncontextmenu: e => e.preventDefault() }, icon(sign));
  return b;
}

function home(m) {
  const { me, today, current } = m;
  if (!day || day > current) { day = current; otherDay = false; }
  const date = day; // dagen som visas, även om klockan passerar midnatt innan vyn ritas om
  const info = me.sum.days.find(d => d.date === day);
  const left = Math.max(0, info.goal - info.done), debt = me.sum.debt;
  const value = amount ?? (left || 10);
  const isToday = day === today, yesterday = addDays(current, -1);
  const before = drawn && drawn.day === day ? drawn.done : info.done;
  drawn = { day, done: info.done };

  const status = outbox.length ? (problem ? 'Sparat i telefonen, skickas när du är online' : 'Sparar …')
    : problem ? 'Ingen kontakt, visar senast hämtade' : '';

  const go = h('button', { class: 'go', onclick: submit });
  const caption = n => { go.textContent = n >= 1 ? 'Regga ' + plural(n, 'pushup', 'pushups') + (isToday ? '' : ' på ' + short(day)) : 'Ange antal'; go.disabled = !(n >= 1 && n <= 2000); };
  const input = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 2000, 'aria-label': 'Antal pushups',
    onfocus: e => e.target.select(), oninput: e => { amount = Math.floor(Number(e.target.value)) || 0; caption(amount); mark(); } });
  input.value = value;
  const set = n => { amount = Math.max(1, Math.min(2000, n)); input.value = amount; caption(amount); mark(); };
  const options = [[10, '10'], [20, '20'], [25, '25']];
  if (left && !options.some(o => o[0] === left)) options.push([left, 'Resten ' + left]);
  if (isToday && debt && left + debt <= 2000) options.push([left + debt, left ? 'Med skuld ' + (left + debt) : 'Skulden ' + debt]);
  const chips = options.slice(-4).map(([n, t]) => [n, h('button', { onclick: () => set(n) }, t)]);
  const mark = () => chips.forEach(([n, b]) => b.setAttribute('aria-pressed', n === Number(input.value)));
  caption(value); mark();

  function submit() {
    const count = Math.floor(Number(input.value));
    if (!(count >= 1 && count <= 2000) || Date.now() - lastSubmit < 1000) return; // dubbeltryck
    lastSubmit = Date.now();
    const op = { action: 'add', id: crypto.randomUUID(), date, count, at: isToday ? new Date().toISOString() : '' };
    amount = null;
    toast(plural(count, 'pushup reggad', 'pushups reggade') + '.', 'Ångra', () => send({ action: 'remove', id: op.id }));
    send(op);
  }

  const pick = (d, other) => { day = d; otherDay = other; amount = null; render(); };
  const dayButtons = h('div', { class: 'days', role: 'group', 'aria-label': 'Dag' },
    h('button', { 'aria-pressed': day === current && !otherDay, onclick: () => pick(current, false) }, isToday || today <= END ? 'Idag' : 'Sista dagen'),
    yesterday >= START && h('button', { 'aria-pressed': day === yesterday && !otherDay, onclick: () => pick(yesterday, false) }, 'Igår'),
    yesterday > START && h('button', { 'aria-pressed': otherDay, onclick: () => pick(day, true) }, 'Annan dag'));
  const dateInput = otherDay && h('input', { class: 'input', type: 'date', min: START, max: current, value: day, 'aria-label': 'Välj dag',
    onchange: e => { const d = e.target.value; if (d >= START && d <= current) pick(d, true); } });

  const mine = entriesOn(me, day);
  const owed = me.sum.days.filter(d => d.owed && d.date !== day);
  const done = info.done >= info.goal;
  return [
    field(me.cls,
      h('div', { class: 'top' }, h('div', {}, h('h1', {}, cap(long(day))), h('p', { class: 'soft small' }, `Dag ${dayNo(day)} av ${dayNo(END)}`)),
        h('button', { class: 'icon', 'aria-label': 'Inställningar', onclick: openSettings }, icon('val'))),
      big(info.done, `av ${info.goal}` + (info.done > info.goal ? `, ${num(info.done - info.goal)} extra` : '')),
      tally(info.done, info.goal, before),
      done && h('p', { class: 'after' }, isToday && today < END ? `Klart för idag. I morgon är målet ${target(addDays(today, 1))}.` : 'Dagen är klar.')),
    below(
      h('section', {}, yesterday >= START && dayButtons, dateInput,
        h('div', { class: 'step' }, stepper('En färre', 'minus', () => set(Number(input.value) - 1)), input,
          stepper('En till', 'plus', () => set(Number(input.value) + 1))),
        h('div', { class: 'chips' }, chips.map(c => c[1])), go,
        h('p', { class: 'soft small status', role: 'status' }, status)),
      mine.length ? h('section', {}, h('h2', {}, 'Dina reggningar ' + (isToday ? 'idag' : short(day))), h('ul', { class: 'list' }, mine.map(e =>
        h('li', {}, h('b', {}, num(e.count)), h('span', { class: 'grow soft' }, when(e)), removeButton(e))))) : '',
      h('section', {}, h('h2', {}, 'Ställningen ' + (today > END ? 'sista dagen' : 'idag')), h('ul', { class: 'score' }, m.players.map(p => {
        const t = p.sum.days.find(d => d.date === current), last = entriesOn(p, current).filter(e => e.at).at(-1);
        const bar = h('i', {}); bar.style.width = Math.min(100, t.done / t.goal * 100) + '%';
        return h('li', { class: p.cls }, h('div', {}, h('span', { class: 'name' }, p.name), h('b', {}, `${num(t.done)} av ${t.goal}`)),
          h('span', { class: 'track' }, bar),
          h('div', { class: 'soft small' }, h('span', {}, last ? 'Senast kl. ' + clock(last.at) : t.done ? '' : 'Inte börjat'),
            p.sum.debt ? h('span', {}, num(p.sum.debt) + ' i skuld') : ''));
      }))),
      debt ? h('section', {}, h('h2', {}, `Du har ${num(debt)} att ta igen`),
        h('p', { class: 'soft' }, 'Allt du gör över dagens mål betalar av skulden.' + (owed.length ? ' Glömde du bara regga? Lägg in det på rätt dag.' : '')),
        h('ul', { class: 'list' }, owed.slice(-3).reverse().map(d => h('li', {}, h('span', { class: 'grow' }, cap(nice(d.date, { weekday: 'long' })) + ' ' + short(d.date)),
          h('span', { class: 'soft' }, num(d.owed) + ' kvar'),
          h('button', { class: 'text', 'aria-label': 'Lägg in ' + long(d.date), onclick: () => logOn(d.date, m) }, 'Lägg in')))),
        owed.length > 3 ? h('p', { class: 'soft small' }, 'Äldre dagar hittar du i kalendern.') : '') : ''),
  ];
}

const entriesOn = (p, d) => p.entries.filter(e => e.date === d).sort((a, b) => a.at.localeCompare(b.at));
const when = e => (e.at ? 'kl. ' + clock(e.at) : 'inlagd i efterhand');
function logOn(d, m) {
  day = d; otherDay = d !== m.current && d !== addDays(m.current, -1); amount = null; page = 'idag';
  render(); scrollTo(0, 0);
}

const removeButton = e => h('button', { class: 'text', 'aria-label': 'Ta bort ' + e.count + ' pushups', onclick: () => {
  send({ action: 'remove', id: e.id });
  toast(plural(e.count, 'pushup borttagen', 'pushups borttagna') + '.', 'Ångra', () => send({ action: 'add', id: crypto.randomUUID(), date: e.date, count: e.count, at: e.at }));
} }, 'Ta bort');

/* ---------- Kalender ---------- */
const WORDS = { klar: 'Klar', ikapp: 'Igentagen', delvis: 'Påbörjad', missad: 'Missad', idag: 'Pågår' };

function calendar(m) {
  const p = m.players.find(x => x.id === calPlayer) || m.me;
  calMonth ||= m.current.slice(0, 7);
  const first = calMonth + '-01', next = addDays(first, 31).slice(0, 7), prev = addDays(first, -1).slice(0, 7);
  const byDate = new Map(p.sum.days.map(d => [d.date, d]));
  const cells = [];
  for (let i = 0; i < weekday(first); i++) cells.push(h('div', {}));
  for (let d = first; d.slice(0, 7) === calMonth; d = addDays(d, 1)) {
    const info = byDate.get(d), st = info ? info.status : 'framtid';
    cells.push(h('button', { class: 'cell ' + st, 'aria-pressed': calDay === d, 'aria-label': `${long(d)}, ${info ? WORDS[st] + ', ' + info.done + ' av ' + info.goal : 'mål ' + target(d)}`,
      onclick: () => { calDay = calDay === d ? null : d; render(); document.querySelector('.detail')?.scrollIntoView({ block: 'nearest' }); } },
      h('b', {}, String(Number(d.slice(8)))), h('i', {}, info ? (st === 'missad' ? '✕' : num(info.done)) : target(d))));
  }
  const turn = to => { calMonth = to; calDay = null; render(); };
  const sel = calDay && byDate.get(calDay), list = sel ? entriesOn(p, calDay) : [];
  const detail = calDay && h('section', { class: 'detail' }, h('h2', {}, cap(long(calDay))),
    h('p', {}, sel ? `${WORDS[sel.status]}. ${num(sel.done)} av ${sel.goal} pushups${sel.owed ? ', ' + num(sel.owed) + ' kvar att ta igen' : ''}.` : `Målet är ${target(calDay)} pushups.`),
    list.length ? h('ul', { class: 'list' }, list.map(e => h('li', {}, h('b', {}, num(e.count)), h('span', { class: 'soft' }, when(e))))) : '',
    sel && p === m.me ? h('button', { class: 'go quiet', onclick: () => logOn(calDay, m) }, 'Regga på den här dagen') : '');
  const sum = p.sum, inMonth = sum.days.filter(d => d.date.slice(0, 7) === calMonth);
  const add = f => inMonth.reduce((a, d) => a + f(d), 0);
  const fact = (name, v) => h('div', {}, h('span', {}, name), h('b', {}, num(v)));
  return [
    field(p.cls,
      h('h1', { class: 'hide' }, 'Kalender'),
      h('div', { class: 'who', role: 'group', 'aria-label': 'Person' }, m.players.map(x =>
        h('button', { 'aria-pressed': x === p, onclick: () => { calPlayer = x.id; render(); } }, x.name))),
      big(sum.cleared, `av ${plural(sum.days.length, 'dag klar', 'dagar klara')}`)),
    below(h('section', { class: p.cls },
      h('div', { class: 'month' },
        h('button', { 'aria-label': 'Föregående månad', disabled: prev < START.slice(0, 7), onclick: () => turn(prev) }, icon('bak')),
        h('h2', {}, cap(nice(first, { month: 'long', year: 'numeric' }))),
        h('button', { 'aria-label': 'Nästa månad', disabled: next > END.slice(0, 7), onclick: () => turn(next) }, icon('fram'))),
      h('div', { class: 'cal' }, ['må', 'ti', 'on', 'to', 'fr', 'lö', 'sö'].map(d => h('span', {}, d)), cells),
      h('div', { class: 'key' }, ['klar', 'ikapp', 'delvis', 'missad'].map(k => h('span', {}, h('span', { class: 'cell ' + k }, k === 'missad' && '✕'), WORDS[k]))),
      detail || ''),
    inMonth.length ? h('section', {}, h('h2', {}, `${p.name} i ${nice(first, { month: 'long' })}`), h('div', { class: 'cols' },
      fact('Pushups', add(d => d.done)), fact('Skuld kvar', add(d => d.owed)), fact('Tomma dagar', add(d => d.date < m.today && !d.logged)))) : '')];
}

/* ---------- Insikter ---------- */
const SLOTS = ['00–03', '03–06', '06–09', '09–12', '12–15', '15–18', '18–21', '21–24'];
const DAYS = ['måndagar', 'tisdagar', 'onsdagar', 'torsdagar', 'fredagar', 'lördagar', 'söndagar'];

/** Jämna steg på axeln, högst tre mellanrum. */
function ticks(v) {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 3) / 3));
  const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x % 1 === 0 && x * 3 >= v);
  return Array.from({ length: Math.ceil(v / step) + 1 }, (_, i) => i * step);
}

/** Gemensam ram: rutnät, avläsning vid tryck och piltangenter. */
function plot({ title, note, desc, max: most, n, draw, labels, readout, start }) {
  const marks = ticks(most), max = marks.at(-1);
  const W = 342, H = 200, L = 42, R = 8, T = 10, B = 24, w = (W - L - R) / n;
  const y = v => T + (H - T - B) * (1 - v / max), x = i => L + w * (i + .5);
  const svg = s('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': desc });
  for (const v of marks) svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: 0, y: y(v) + 4 }, num(v)));
  const out = h('div', { class: 'cols', 'aria-live': 'polite' });
  const hits = [];
  const read = i => { hits.forEach((r, j) => r.classList.toggle('sel', n > 1 && i === j)); out.replaceChildren(...readout(i).map(([name, v, mark]) => h('div', { class: mark }, h('span', {}, mark && h('i', { class: mark === 'goal' ? 'dash' : 'dot' }), name), h('b', {}, v)))); };
  for (let i = 0; i < n; i++) {
    const r = s('rect', { class: 'hit', x: L + w * i, y: T, width: w, height: H - T - B });
    hits.push(r); svg.append(r);
  }
  const at = e => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - b.left) / b.width * W - L) / w))); };
  svg.addEventListener('pointermove', e => read(at(e)));
  svg.addEventListener('pointerdown', e => read(at(e)));
  let cur = start;
  svg.setAttribute('tabindex', '0');
  svg.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); cur = Math.max(0, Math.min(n - 1, cur + step)); read(cur); }
  });
  draw(svg, { x, y, w, base: y(0) });
  labels.forEach(([i, t, a]) => svg.append(s('text', { x: a === 'start' ? L : a === 'end' ? W - R : x(i), y: H - 6, 'text-anchor': a || 'middle' }, t)));
  read(start);
  return h('section', {}, h('h2', {}, title), out, svg, note && h('p', { class: 'note small' }, note));
}

function bar(svg, x, w, y, base, cls) {
  if (base - y < .5) return;
  const r = Math.min(4, w / 2, base - y);
  svg.append(s('path', { class: 'bar ' + cls, d: `M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z` }));
}

function insights(m) {
  const { me } = m, other = m.players[1];
  const row = (name, f) => h('tr', {}, h('th', { scope: 'row' }, name), m.players.map(p => h('td', {}, f(p.sum))));
  const days = me.sum.days, n = days.length, sel = n - 1;
  const both = f => m.players.map(p => [p.name, num(f(p)), p.cls]);

  const diff = me.sum.total - other.sum.total, leader = diff < 0 ? other : me;
  let all = 0; for (let d = START; d <= END; d = addDays(d, 1)) all += target(d);
  const share = (me.sum.total / all * 100).toLocaleString('sv-SE', { maximumFractionDigits: 1 });
  const missed = Array(7).fill(0);
  days.forEach(d => { if (d.date < m.today && !d.logged) missed[weekday(d.date)]++; });
  const worst = Math.max(...missed), forgets = worst > 1 && missed.filter(x => x === worst).length === 1;
  const times = byTime(me.entries), timed = times.reduce((a, b) => a + b, 0), top = times.indexOf(Math.max(...times));

  let g = 0; const goals = days.map(d => (g += d.goal));
  const totals = new Map(m.players.map(p => { let a = 0; return [p, p.sum.days.map(d => (a += d.done))]; }));
  const ends = n > 1 ? [[0, short(days[0].date), 'start'], [n - 1, short(days[n - 1].date), 'end']] : [[0, short(days[0].date)]];
  const race = n < 2 ? '' : plot({
    title: 'Totalt under året', desc: 'Linjediagram över totalt antal pushups mot målet. Piltangenterna byter dag.', n, start: sel, labels: ends,
    max: Math.max(g, ...m.players.map(p => p.sum.total)),
    note: `Hela året är ${num(all)} pushups. Du har gjort ${share} %.`,
    readout: i => [['Dag', short(days[i].date)], ...both(p => totals.get(p)[i]), ['Målet', num(goals[i]), 'goal']],
    draw: (svg, { x, y }) => {
      const path = v => v.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(t).toFixed(1)}`).join('');
      svg.append(s('path', { class: 'goal-line', d: path(goals) }));
      [...m.players].reverse().forEach(p => svg.append(s('path', { class: 'line ' + p.cls, d: path(totals.get(p)) }),
        s('circle', { class: 'pt ' + p.cls, cx: x(n - 1), cy: y(p.sum.total), r: 5 })));
    },
  });

  const recent = days.slice(-14), off = n - recent.length;
  const daily = plot({
    title: recent.length < 14 ? 'Per dag' : 'Per dag, senaste två veckorna', desc: 'Stapeldiagram över pushups per dag mot dagens mål. Piltangenterna byter dag.', n: recent.length, start: recent.length - 1,
    max: Math.max(...recent.map(d => d.goal), ...m.players.flatMap(p => p.sum.days.slice(off).map(d => d.done))),
    note: forgets && `Du glömmer oftast på ${DAYS[missed.indexOf(worst)]}, ${worst} gånger hittills.`,
    labels: recent.length > 1 ? [[0, short(recent[0].date), 'start'], [recent.length - 1, short(recent.at(-1).date), 'end']] : [[0, short(recent[0].date)]],
    readout: i => [['Dag', short(recent[i].date)], ...both(p => p.sum.days[off + i].done), ['Målet', num(recent[i].goal), 'goal']],
    draw: (svg, { x, y, w, base }) => {
      const b = Math.min(20, (w - 6) / 2);
      m.players.forEach((p, k) => p.sum.days.slice(off).forEach((d, i) => bar(svg, x(i) + (k ? 1 : -b - 1), b, y(d.done), base, p.cls)));
      recent.forEach((d, i) => svg.append(s('line', { class: 'goal-line', x1: x(i) - w / 2, x2: x(i) + w / 2, y1: y(d.goal), y2: y(d.goal) })));
    },
  });

  const slots = new Map(m.players.map(p => [p, byTime(p.entries)]));
  const most = Math.max(...[...slots.values()].flat());
  const hours = most ? plot({
    title: 'När på dygnet', desc: 'Stapeldiagram över pushups per tid på dygnet. Piltangenterna byter tid.', n: 8, max: most, start: top,
    note: timed > 0 && `Du gör flest pushups kl. ${SLOTS[top]}, ${Math.round(times[top] / timed * 100)} % av alla.`, labels: [0, 2, 4, 6].map(i => [i, SLOTS[i]]),
    readout: i => [['Klockan', SLOTS[i]], ...both(p => slots.get(p)[i])],
    draw: (svg, { x, y, base }) => m.players.forEach((p, k) => slots.get(p).forEach((v, i) => bar(svg, x(i) + (k ? 1 : -15), 14, y(v), base, p.cls))),
  }) : h('section', {}, h('h2', {}, 'När på dygnet'), h('p', { class: 'soft' }, 'Visas när någon reggat på själva dagen.'));

  return [
    field(leader.cls, h('h1', {}, diff ? leader.name + ' leder' : 'Ni ligger lika'),
      h('p', { class: 'soft small' }, `Efter ${plural(n, 'dag', 'dagar')}`),
      diff ? big(Math.abs(diff), `${Math.abs(diff) === 1 ? 'pushup' : 'pushups'} före ${(diff < 0 ? me : other).name}`) : big(me.sum.total, 'pushups var')),
    below(h('section', {}, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Hittills'), m.players.map(p => h('th', { scope: 'col', class: p.cls }, h('span', { class: 'dot' }), p.name)))),
      h('tbody', {}, row('Totalt', x => num(x.total)), row('Snitt per dag', x => num(x.average)), row('Bästa dagen', x => num(x.best.done)),
        row('Dagar i rad', x => num(x.streak)), row('Klarade dagar', x => num(x.cleared)), row('Tomma dagar', x => num(x.unlogged)),
        row('Över dagsmålen', x => num(x.over)), row('Betald skuld', x => num(x.paid)), row('Skuld kvar', x => num(x.debt))))),
      race, daily, hours)];
}

/* ---------- Start ---------- */
readKey(); render(); sync();
addEventListener('hashchange', () => { readKey(); problem = ''; render(); sync(); });
addEventListener('online', sync);
let seen = dayOf(new Date());
function newDay() {
  const now = dayOf(new Date());
  if (now !== seen) { seen = now; day = null; amount = null; calMonth = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { newDay(); render(); sync(); } });
// Så att den andres pushups dyker upp medan sidan är öppen.
setInterval(() => { if (!document.hidden && navigator.onLine) { newDay(); sync(); } }, 60000);
$('sheet').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
navigator.serviceWorker?.register('sw.js').catch(() => { /* sidan fungerar ändå, bara inte utan nät */ });
