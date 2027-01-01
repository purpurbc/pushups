import { API_URL } from './config.js';
import { START, END, addDays, dayNo, target, weekday, dayOf, clampDay, summarize, byTime, merge } from './rules.js';

/* ---------- Lagring i telefonen och synk ---------- */
const KEY = /^[0-9a-f]{64}$/;
const disk = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('pushups.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pushups.' + k, JSON.stringify(v)); } catch { /* privat läge */ } },
};
let key = null, data = null, outbox = [], problem = '', syncing = false;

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
      if (res.ok) data = { me: res.me, players: res.players, entries: res.entries };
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
function refresh() {
  const el = document.activeElement;
  if (el?.tagName !== 'INPUT') return render();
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

function render() {
  const nav = $('nav'), view = $('view');
  if (!key || problem === 'nekad') { nav.hidden = true; view.replaceChildren(...locked()); return; }
  if (!data) {
    nav.hidden = true;
    view.replaceChildren(h('h1', {}, 'Pushups 2027'), h('p', { class: 'soft' }, problem ? 'Ingen kontakt med kalkylarket.' : 'Hämtar …'),
      problem ? h('button', { class: 'go', onclick: retry }, 'Försök igen') : '');
    return;
  }
  const m = model();
  nav.hidden = false;
  nav.replaceChildren(...[['idag', 'Idag'], ['kalender', 'Kalender'], ['insikter', 'Insikter']].map(([id, name]) =>
    h('button', { 'aria-current': page === id && 'page', onclick: () => { page = id; render(); scrollTo(0, 0); } }, name)));
  view.className = m.me.cls;
  view.replaceChildren(...(/^Spelare \d$/.test(m.me.name) ? welcome(m) : { idag: home, kalender: calendar, insikter: insights }[page](m)));
}
const retry = () => { problem = ''; render(); sync(); };

function locked() {
  return [h('h1', {}, 'Pushups 2027'),
    h('p', { class: 'soft' }, key ? 'Länken gäller inte längre. Öppna din nya personliga länk.' : 'Öppna sidan med din personliga länk. Du behöver bara göra det en gång på den här telefonen.')];
}

function welcome(m) {
  $('nav').hidden = true;
  const input = h('input', { class: 'date', id: 'name', maxlength: 20, autocomplete: 'given-name' });
  const save = () => {
    const name = input.value.trim();
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 -]{0,19}$/.test(name) || /^Spelare \d$/.test(name)) return toast('Skriv ett namn med bokstäver, högst 20 tecken.');
    send({ action: 'rename', name });
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  return [h('h1', {}, 'Vad heter du?'), h('p', { class: 'soft' }, 'Namnet syns för er båda.'),
    h('label', { for: 'name', class: 'small' }, 'Namn'), input, h('button', { class: 'go', onclick: save }, 'Spara namn')];
}

/* ---------- Idag ---------- */
function tally(done, goal, before) {
  // Ett streck per pushup, det femte korsar gruppen. Krymper när målet växer.
  const groups = Math.ceil(goal / 5), cols = goal <= 100 ? 7 : goal <= 200 ? 12 : 16;
  const W = 40, H = 40, rows = Math.ceil(groups / cols);
  const svg = s('svg', { class: 'tally', viewBox: `0 0 ${cols * W - 8} ${rows * H - 6}`, role: 'img', 'aria-label': `${done} av ${goal} gjorda` });
  for (let i = 0; i < goal; i++) {
    const g = Math.floor(i / 5), x = (g % cols) * W + 3, y = Math.floor(g / cols) * H + 3, n = i % 5;
    const on = i < done, fresh = on && i >= before;
    const p = s('path', { d: n < 4 ? `M${x + 3 + n * 6.5} ${y}v27` : `M${x - 1} ${y + 20}l27 -13`, 'stroke-width': 3, class: on ? (fresh ? 'on new' : 'on') : '' });
    if (fresh) p.style.animationDelay = Math.min(900, (i - before) * 14) + 'ms';
    svg.append(p);
  }
  return svg;
}

function home(m) {
  const { me, today, current } = m;
  if (today < START) return [h('h1', {}, 'Pushups 2027'), h('p', { class: 'soft' }, 'Utmaningen börjar 1 januari med 50 pushups.')];
  if (!day || day > current) { day = current; otherDay = false; }
  const info = me.sum.days.find(d => d.date === day);
  const left = Math.max(0, info.goal - info.done), debt = me.sum.debt;
  const value = amount ?? (left || 10);
  const isToday = day === today, yesterday = addDays(current, -1);
  const before = drawn && drawn.day === day ? drawn.done : info.done;
  drawn = { day, done: info.done };

  const status = outbox.length ? (problem ? 'Sparat i telefonen, skickas när du är online' : 'Sparar …')
    : problem ? 'Ingen kontakt, visar senast hämtade' : '';

  const go = h('button', { class: 'go', onclick: submit });
  const label = n => { go.textContent = n >= 1 ? 'Regga ' + plural(n, 'pushup', 'pushups') + (isToday ? '' : ' på ' + short(day)) : 'Ange antal'; go.disabled = !(n >= 1 && n <= 2000); };
  const input = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 2000, 'aria-label': 'Antal pushups',
    onfocus: e => e.target.select(), oninput: e => { amount = Math.floor(Number(e.target.value)) || 0; label(amount); mark(); } });
  input.value = value;
  const set = n => { amount = Math.max(1, Math.min(2000, n)); input.value = amount; label(amount); mark(); };
  const options = [[10, '10'], [20, '20'], [25, '25']];
  if (left && !options.some(o => o[0] === left)) options.push([left, 'Resten, ' + left]);
  if (isToday && debt) options.push([left + debt, left ? 'Med skuld, ' + (left + debt) : 'Skulden, ' + debt]);
  const chips = options.slice(-4).map(([n, t]) => [n, h('button', { onclick: () => set(n) }, t)]);
  const mark = () => chips.forEach(([n, b]) => b.setAttribute('aria-pressed', n === Number(input.value)));
  label(value); mark();

  function submit() {
    const count = Math.floor(Number(input.value));
    if (!(count >= 1 && count <= 2000) || Date.now() - lastSubmit < 1000) return; // dubbeltryck
    lastSubmit = Date.now();
    const op = { action: 'add', id: crypto.randomUUID(), date: day, count, at: isToday ? new Date().toISOString() : '' };
    amount = null;
    toast(plural(count, 'pushup reggad', 'pushups reggade') + '.', 'Ångra', () => send({ action: 'remove', id: op.id }));
    send(op);
  }

  const pick = (d, other) => { day = d; otherDay = other; amount = null; render(); };
  const dayButtons = h('div', { class: 'days', role: 'group', 'aria-label': 'Dag' },
    h('button', { 'aria-pressed': day === current && !otherDay, onclick: () => pick(current, false) }, isToday || today <= END ? 'Idag' : 'Sista dagen'),
    yesterday >= START && h('button', { 'aria-pressed': day === yesterday && !otherDay, onclick: () => pick(yesterday, false) }, 'Igår'),
    yesterday > START && h('button', { 'aria-pressed': otherDay, onclick: () => pick(day, true) }, 'Annan dag'));
  const dateInput = otherDay && h('input', { class: 'date', type: 'date', min: START, max: current, value: day, 'aria-label': 'Välj dag',
    onchange: e => { const d = e.target.value; if (d >= START && d <= current) pick(d, true); } });

  const mine = me.entries.filter(e => e.date === day).sort((a, b) => a.at.localeCompare(b.at));
  return [
    h('header', { class: 'top' }, h('h1', {}, cap(long(day))), h('span', { class: 'soft small' }, 'Dag ' + dayNo(day))),
    h('div', { class: 'goal' }, h('strong', {}, num(info.done)), h('span', {}, 'av ' + info.goal + (info.done > info.goal ? ', ' + (info.done - info.goal) + ' extra' : info.done === info.goal ? ', klart' : ''))),
    tally(info.done, info.goal, before),
    h('div', { class: 'log' }, yesterday >= START && dayButtons, dateInput,
      h('div', { class: 'step' }, h('button', { 'aria-label': 'En färre', onclick: () => set(Number(input.value) - 1) }, '−'), input,
        h('button', { 'aria-label': 'En till', onclick: () => set(Number(input.value) + 1) }, '+')),
      h('div', { class: 'chips' }, chips.map(c => c[1])), go),
    h('p', { class: 'soft small', role: 'status' }, status),
    h('section', {}, h('h2', {}, 'Ställningen idag'), h('ul', { class: 'list' }, m.players.map(p => {
      const t = p.sum.days.find(d => d.date === current);
      return h('li', { class: p.cls }, h('span', { class: 'dot' }), h('span', { class: 'grow' }, p.name),
        p.sum.debt ? h('span', { class: 'soft small' }, 'skuld ' + num(p.sum.debt)) : '', h('b', {}, num(t.done) + ' av ' + t.goal));
    }))),
    debt ? h('section', {}, h('h2', {}, 'Du har ' + num(debt) + ' att ta igen'),
      h('p', { class: 'soft' }, 'Allt du gör över dagens mål betalar av skulden. Glömde du bara regga? Välj dagen ovanför och lägg in den.')) : '',
    mine.length ? h('section', {}, h('h2', {}, 'Dina reggningar ' + (isToday ? 'idag' : short(day))), h('ul', { class: 'list' }, mine.map(e =>
      h('li', {}, h('b', {}, num(e.count)), h('span', { class: 'grow soft' }, e.at ? 'kl. ' + clock(e.at) : 'inlagd i efterhand'), removeButton(e))))) : '',
  ];
}

const removeButton = e => h('button', { class: 'text', 'aria-label': 'Ta bort ' + e.count + ' pushups', onclick: () => {
  send({ action: 'remove', id: e.id });
  toast(plural(e.count, 'pushup borttagen', 'pushups borttagna') + '.', 'Ångra', () => send({ action: 'add', id: crypto.randomUUID(), date: e.date, count: e.count, at: e.at }));
} }, 'Ta bort');

/* ---------- Kalender ---------- */
const switcher = (m, selected, choose) => h('div', { class: 'switch', role: 'group', 'aria-label': 'Person' },
  m.players.map(p => h('button', { 'aria-pressed': p.id === selected, onclick: () => choose(p.id) }, p.name)));
const WORDS = { klar: 'Klar', ikapp: 'Igentagen', delvis: 'Påbörjad, skuld kvar', missad: 'Missad', idag: 'Pågår' };

function calendar(m) {
  const p = m.players.find(x => x.id === calPlayer) || m.me;
  calMonth ||= m.current.slice(0, 7);
  const first = calMonth + '-01', next = addDays(first, 31).slice(0, 7), prev = addDays(first, -1).slice(0, 7);
  const byDate = new Map(p.sum.days.map(d => [d.date, d]));
  const cells = [];
  for (let i = 0; i < weekday(first); i++) cells.push(h('div', {}));
  for (let d = first; d.slice(0, 7) === calMonth; d = addDays(d, 1)) {
    const info = m.today >= START && byDate.get(d), st = info ? info.status : 'framtid';
    cells.push(h('button', { class: 'cell ' + st, 'aria-pressed': calDay === d, 'aria-label': `${long(d)}, ${info ? WORDS[st] + ', ' + info.done + ' av ' + info.goal : 'mål ' + target(d)}`,
      onclick: () => { calDay = calDay === d ? null : d; render(); } },
      h('b', {}, String(Number(d.slice(8)))), h('i', {}, info ? (st === 'missad' ? '✕' : num(info.done)) : target(d))));
  }
  const turn = to => { calMonth = to; calDay = null; render(); };
  const sel = calDay && byDate.get(calDay);
  const detail = calDay && h('section', {}, h('h2', {}, cap(long(calDay))),
    h('p', {}, sel ? `${WORDS[sel.status]}. ${num(sel.done)} av ${sel.goal} pushups${sel.owed ? ', ' + num(sel.owed) + ' kvar att ta igen' : ''}.` : `Målet är ${target(calDay)} pushups.`),
    sel && p === m.me && h('button', { class: 'go', onclick: () => {
      day = calDay; otherDay = day !== m.current && day !== addDays(m.current, -1); amount = null; page = 'idag'; render(); scrollTo(0, 0);
    } }, 'Regga på den här dagen'));
  const sum = p.sum;
  return [h('h1', {}, 'Kalender'),
    h('section', { class: p.cls }, switcher(m, p.id, id => { calPlayer = id; render(); }),
      h('div', { class: 'month' },
        h('button', { 'aria-label': 'Föregående månad', disabled: prev < START.slice(0, 7), onclick: () => turn(prev) }, '‹'),
        h('h2', {}, cap(nice(first, { month: 'long', year: 'numeric' }))),
        h('button', { 'aria-label': 'Nästa månad', disabled: next > END.slice(0, 7), onclick: () => turn(next) }, '›')),
      h('div', { class: 'cal' }, ['må', 'ti', 'on', 'to', 'fr', 'lö', 'sö'].map(d => h('span', {}, d)), cells),
      h('div', { class: 'key' }, ['klar', 'ikapp', 'delvis', 'missad'].map(k => h('span', {}, h('span', { class: 'cell ' + k }), WORDS[k]))),
      detail || ''),
    h('section', {}, h('p', {}, sum.unlogged ? `${p.name} har ${plural(sum.unlogged, 'dag', 'dagar')} utan reggning.` : `${p.name} har inte missat att regga någon dag.`))];
}

/* ---------- Insikter ---------- */
const SLOTS = ['00–03', '03–06', '06–09', '09–12', '12–15', '15–18', '18–21', '21–24'];
const DAYS = ['måndagar', 'tisdagar', 'onsdagar', 'torsdagar', 'fredagar', 'lördagar', 'söndagar'];

function legend(m, goal) {
  return h('div', { class: 'legend' }, m.players.map(p => h('span', { class: p.cls }, h('span', { class: 'dot' }), p.name)),
    goal && h('span', {}, h('span', { class: 'dash' }), 'Målet'));
}

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 10)));
  return [1, 2, 4, 5, 10].map(x => x * p).find(x => x >= v);
}

/** Gemensam ram: rutnät, avläsning vid tryck och piltangenter. */
function plot({ title, desc, max, n, draw, labels, readout, start }) {
  const W = 360, H = 200, L = 46, R = 8, T = 10, B = 24, w = (W - L - R) / n;
  const y = v => T + (H - T - B) * (1 - v / max), x = i => L + w * (i + .5);
  const svg = s('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': desc });
  for (const v of [0, max / 2, max]) svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
  const out = h('p', { class: 'read', 'aria-live': 'polite' });
  const hits = [];
  const show = i => { hits.forEach((r, j) => r.classList.toggle('sel', n > 1 && i === j)); out.textContent = readout(i); };
  for (let i = 0; i < n; i++) {
    const r = s('rect', { class: 'hit', x: L + w * i, y: T, width: w, height: H - T - B });
    hits.push(r); svg.append(r);
  }
  const at = e => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - b.left) / b.width * W - L) / w))); };
  svg.addEventListener('pointermove', e => show(at(e)));
  svg.addEventListener('pointerdown', e => show(at(e)));
  let cur = start;
  svg.setAttribute('tabindex', '0');
  svg.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); cur = Math.max(0, Math.min(n - 1, cur + step)); show(cur); }
  });
  draw(svg, { x, y, w, base: y(0) });
  labels.forEach(([i, t, a]) => svg.append(s('text', { x: a === 'start' ? L : a === 'end' ? W - R : x(i), y: H - 6, 'text-anchor': a || 'middle' }, t)));
  show(start);
  return h('section', {}, h('h2', {}, title), out, svg);
}

function bar(svg, x, w, y, base, cls) {
  if (base - y < .5) return;
  const r = Math.min(4, w / 2, base - y);
  svg.append(s('path', { class: 'bar ' + cls, d: `M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z` }));
}

function facts(m) {
  const { me, players } = m, out = [], other = players[1];
  const times = byTime(me.entries), timed = times.reduce((a, b) => a + b, 0);
  if (timed) { const i = times.indexOf(Math.max(...times)); out.push(`Du gör flest pushups kl. ${SLOTS[i]}, ${Math.round(times[i] / timed * 100)} % av alla.`); }
  const missed = Array(7).fill(0);
  me.sum.days.forEach(d => { if (d.date < m.today && !d.logged) missed[weekday(d.date)]++; });
  const worst = Math.max(...missed);
  if (worst > 1 && missed.filter(x => x === worst).length === 1) out.push(`Du glömmer oftast på ${DAYS[missed.indexOf(worst)]}, ${worst} gånger hittills.`);
  const diff = me.sum.total - other.sum.total;
  out.push(diff ? `${diff > 0 ? 'Du' : other.name} leder med ${num(Math.abs(diff))} pushups.` : 'Ni ligger exakt lika.');
  if (me.sum.over) out.push(`Du har gjort ${num(me.sum.over)} över dagsmålen${me.sum.paid ? `, varav ${num(me.sum.paid)} betalade skuld` : ''}.`);
  let all = 0; for (let d = START; d <= END; d = addDays(d, 1)) all += target(d);
  out.push(`Hela året är ${num(all)} pushups. Du har gjort ${(me.sum.total / all * 100).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} %.`);
  return out;
}

function insights(m) {
  if (m.today < START) return [h('h1', {}, 'Insikter'), h('p', { class: 'soft' }, 'Kommer när utmaningen har börjat.')];
  const row = (name, f) => h('tr', {}, h('th', { scope: 'row' }, name), m.players.map(p => h('td', {}, f(p.sum))));
  const days = m.me.sum.days, n = days.length, sel = n - 1;
  const both = f => m.players.map(p => p.name + ' ' + f(p)).join(', ');

  let g = 0; const goals = days.map(d => (g += d.goal));
  const totals = new Map(m.players.map(p => { let a = 0; return [p, p.sum.days.map(d => (a += d.done))]; }));
  const ends = n > 1 ? [[0, short(days[0].date), 'start'], [n - 1, short(days[n - 1].date), 'end']] : [[0, short(days[0].date)]];
  const race = plot({
    title: 'Totalt under året', desc: 'Linjediagram över totalt antal pushups mot målet. Piltangenterna byter dag.', n, start: sel, labels: ends,
    max: niceMax(Math.max(g, ...m.players.map(p => p.sum.total))),
    readout: i => `${cap(short(days[i].date))}: ${both(p => num(totals.get(p)[i]))}, målet ${num(goals[i])}`,
    draw: (svg, { x, y }) => {
      const path = v => v.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(t).toFixed(1)}`).join('');
      svg.append(s('path', { class: 'goal-line', d: path(goals) }));
      [...m.players].reverse().forEach(p => svg.append(s('path', { class: 'line ' + p.cls, d: path(totals.get(p)) }),
        s('circle', { class: 'pt ' + p.cls, cx: x(n - 1), cy: y(p.sum.total), r: 5 })));
    },
  });

  const recent = days.slice(-14), off = n - recent.length;
  const daily = plot({
    title: 'Per dag, senaste två veckorna', desc: 'Stapeldiagram över pushups per dag mot dagens mål. Piltangenterna byter dag.', n: recent.length, start: recent.length - 1,
    max: niceMax(Math.max(...recent.map(d => d.goal), ...m.players.flatMap(p => p.sum.days.slice(off).map(d => d.done)))),
    labels: recent.length > 1 ? [[0, short(recent[0].date), 'start'], [recent.length - 1, short(recent.at(-1).date), 'end']] : [[0, short(recent[0].date)]],
    readout: i => `${cap(short(recent[i].date))}: ${both(p => num(p.sum.days[off + i].done))}, målet ${recent[i].goal}`,
    draw: (svg, { x, y, w, base }) => {
      const b = Math.min(20, (w - 6) / 2);
      m.players.forEach((p, k) => p.sum.days.slice(off).forEach((d, i) => bar(svg, x(i) + (k ? 1 : -b - 1), b, y(d.done), base, p.cls)));
      recent.forEach((d, i) => svg.append(s('line', { class: 'goal-line', x1: x(i) - w / 2, x2: x(i) + w / 2, y1: y(d.goal), y2: y(d.goal) })));
    },
  });

  const slots = new Map(m.players.map(p => [p, byTime(p.entries)]));
  const most = Math.max(...[...slots.values()].flat());
  const hours = most ? plot({
    title: 'När på dygnet', desc: 'Stapeldiagram över pushups per tid på dygnet. Piltangenterna byter tid.', n: 8, max: niceMax(most),
    start: slots.get(m.me).indexOf(Math.max(...slots.get(m.me))), labels: [0, 2, 4, 6].map(i => [i, SLOTS[i]]),
    readout: i => `Kl. ${SLOTS[i]}: ${both(p => num(slots.get(p)[i]))}`,
    draw: (svg, { x, y, base }) => m.players.forEach((p, k) => slots.get(p).forEach((v, i) => bar(svg, x(i) + (k ? 1 : -15), 14, y(v), base, p.cls))),
  }) : h('section', {}, h('h2', {}, 'När på dygnet'), h('p', { class: 'soft' }, 'Visas när någon reggat på själva dagen.'));

  return [h('h1', {}, 'Insikter'),
    h('section', {}, h('ul', { class: 'facts' }, facts(m).map(t => h('li', {}, t)))),
    h('section', {}, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Hittills'), m.players.map(p => h('th', { scope: 'col', class: p.cls }, h('span', { class: 'dot' }), p.name)))),
      h('tbody', {}, row('Totalt', x => num(x.total)), row('Att ta igen', x => num(x.debt)), row('Över målet', x => num(x.over)),
        row('Klarade dagar', x => num(x.cleared)), row('Dagar utan reggning', x => num(x.unlogged)), row('Dagar i rad', x => num(x.streak)),
        row('Snitt per dag', x => num(x.average)), row('Bästa dagen', x => num(x.best.done))))),
    h('section', {}, legend(m, true)), race, daily, hours];
}

/* ---------- Start ---------- */
readKey(); render(); sync();
addEventListener('hashchange', () => { readKey(); problem = ''; render(); sync(); });
addEventListener('online', sync);
let seen = dayOf(new Date());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const now = dayOf(new Date());
  if (now !== seen) { seen = now; day = null; amount = null; calMonth = null; }
  render(); sync();
});
