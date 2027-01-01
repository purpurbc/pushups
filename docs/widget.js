// Widget för appen Scriptable på iPhone. Sätts ihop med rules.js, API-adressen och
// din personliga länk på sidan widget.html. LINK, API_URL och reglerna finns alltså redan här.
const files = FileManager.local();
const store = files.joinPath(files.documentsDirectory(), 'pushups-widget.json');
const KEY = LINK.split('#')[1];
const COLORS = { 1: '1b3fae', 2: 'bf400f' };

let saved = {};
try { if (files.fileExists(store)) saved = JSON.parse(files.readString(store)); } catch { /* börja om */ }
if (saved.key !== KEY) saved = { key: KEY };
const save = more => { Object.assign(saved, more); files.writeString(store, JSON.stringify(saved)); };

async function call(op) {
  const req = new Request(API_URL);
  req.method = 'POST';
  req.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
  req.body = JSON.stringify({ ...op, key: KEY });
  req.timeoutInterval = 15;
  const res = await req.loadJSON();
  if (res.ok) save({ data: { me: res.me, players: res.players, entries: res.entries }, at: Date.now() });
  return res;
}

const today = dayOf(new Date());
const sumOf = id => summarize(saved.data.entries.filter(e => e.player === id), today);
const doneToday = id => sumOf(id).days.find(d => d.date === clampDay(today)).done;

/** Knapparna bär med sig vad de visade, så att en gammal widget aldrig reggar fel. */
async function act(action) {
  const [what, id, date, count, shown] = action.split('|');
  let res = await call({ action: 'load' });
  if (!res.ok) throw new Error(res.error);
  if (what === 'angra') res = await call({ action: 'remove', id });
  else if (date === today && doneToday(saved.data.me) === Number(shown)) {
    res = await call({ action: 'add', id, date, count: Number(count), at: new Date().toISOString() });
    if (res.ok) save({ undo: id });
  }
  if (!res.ok) throw new Error(res.error);
}

/** Dagens mål som streck i femgrupper, så stora som får plats. */
function tally(done, goal, width, height) {
  const groups = Math.ceil(goal / 5);
  let cols = 5;
  while (Math.ceil(groups / cols) * (width / cols) > height) cols++;
  const cell = width / cols, k = cell / 42;
  const ctx = new DrawContext();
  ctx.size = new Size(width, Math.ceil(groups / cols) * cell);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const draw = (from, to, color) => {
    if (to <= from) return;
    const path = new Path();
    for (let i = from; i < to; i++) {
      const g = Math.floor(i / 5), x = (g % cols) * cell, y = Math.floor(g / cols) * cell, n = i % 5;
      const [x1, y1, x2, y2] = n < 4 ? [6 + n * 7, 4, 6 + n * 7, 33] : [2, 25, 31, 12];
      path.move(new Point(x + x1 * k, y + y1 * k));
      path.addLine(new Point(x + x2 * k, y + y2 * k));
    }
    ctx.addPath(path);
    ctx.setStrokeColor(color);
    ctx.setLineWidth(Math.max(1, 3.5 * k));
    ctx.strokePath();
  };
  const now = Math.min(done, goal);
  draw(now, goal, new Color('ffffff', .28));
  draw(0, now, Color.white());
  return ctx.getImage();
}

function write(box, text, font, opacity = 1, color = Color.white()) {
  const t = box.addText(text);
  t.font = font; t.textColor = color; t.textOpacity = opacity; t.lineLimit = 1; t.minimumScaleFactor = .6;
  return t;
}

function button(box, text, id) {
  const b = box.addStack();
  b.backgroundColor = Color.white();
  b.cornerRadius = 12;
  b.size = new Size(116, 42);
  b.centerAlignContent();
  write(b, text, Font.boldSystemFont(15), 1, new Color('17191c'));
  if (b.setAction) b.setAction(text, { id }); else b.url = LINK; // äldre Scriptable: öppna sidan i stället
}

function build(family, problem) {
  const w = new ListWidget();
  w.url = LINK;
  const lock = String(family).startsWith('accessory');
  if (!saved.data) {
    if (!lock) w.backgroundColor = new Color(COLORS[1]);
    write(w, problem === 'nekad' ? 'Länken gäller inte. Hämta koden igen.' : 'Ingen kontakt', Font.semiboldSystemFont(14)).lineLimit = 3;
    return w;
  }
  const { me, players } = saved.data, other = players.find(p => p.id !== me);
  const date = clampDay(today), goal = target(date), mine = doneToday(me), theirs = doneToday(other.id);
  const left = Math.max(0, goal - mine), debt = sumOf(me).debt;

  if (family === 'accessoryInline') { w.addText(left ? `${left} pushups kvar` : 'Pushups klara'); return w; }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    write(w, left ? String(left) : '✓', Font.boldSystemFont(20)).centerAlignText();
    write(w, left ? 'kvar' : 'klart', Font.systemFont(11)).centerAlignText();
    return w;
  }
  if (lock) {
    write(w, `${mine} av ${goal} pushups`, Font.boldSystemFont(16));
    write(w, `${other.name} ${theirs}`, Font.systemFont(14));
    return w;
  }

  const wide = family !== 'small';
  w.backgroundColor = new Color(COLORS[me]);
  w.setPadding(14, 16, 14, 16);
  const row = w.addStack();
  const main = row.addStack();
  main.layoutVertically();
  const head = problem === 'nekad' ? 'Länken gäller inte' : saved.failed ? 'Sparades inte, försök igen' : problem ? 'Ingen kontakt' : `Dag ${dayNo(date)}`;
  write(main, head, Font.semiboldSystemFont(13), .85);
  const big = main.addStack();
  big.bottomAlignContent();
  write(big, String(mine), Font.heavySystemFont(40));
  big.addSpacer(5);
  const of = big.addStack();
  of.setPadding(0, 0, 7, 0);
  write(of, `av ${goal}`, Font.mediumSystemFont(14), .9);
  main.addSpacer(4);
  const width = wide ? 136 : 122, height = wide ? 48 : 38;
  const image = tally(mine, goal, width, height);
  const pic = main.addImage(image);
  pic.imageSize = image.size;
  if (!wide) {
    main.addSpacer();
    write(main, `${other.name} ${theirs}`, Font.mediumSystemFont(13), .85);
    return w;
  }

  row.addSpacer();
  const side = row.addStack();
  side.layoutVertically();
  side.size = new Size(116, 0);
  write(side, other.name, Font.semiboldSystemFont(13), .85);
  write(side, `${theirs} av ${goal}`, Font.boldSystemFont(17));
  if (debt) write(side, `Din skuld ${debt}`, Font.mediumSystemFont(13), .85);
  side.addSpacer();
  const undo = saved.undo && saved.data.entries.some(e => e.id === saved.undo && e.date === today);
  if (today < START || today > END) return w;
  if (left) button(side, `Regga ${left}`, ['regga', UUID.string().toLowerCase(), today, left, mine].join('|'));
  else if (undo) button(side, 'Ångra', 'angra|' + saved.undo);
  else write(side, 'Klart för idag', Font.semiboldSystemFont(15));
  return w;
}

let problem = '';
const action = args.widgetAction && args.widgetAction.id;
try {
  if (action) { await act(action); save({ failed: false }); }
  // Efter ett tryck ritas widgeten om direkt, då räcker det som nyss hämtades.
  else if (Date.now() - (saved.at || 0) > 20000) {
    const res = await call({ action: 'load' });
    if (!res.ok) problem = res.error;
    save({ failed: false });
  }
} catch {
  problem = 'offline';
  if (action) save({ failed: true, at: Date.now() });
}

const widget = build(config.widgetFamily || 'medium', problem);
widget.refreshAfterDate = new Date(Date.now() + 15 * 60000);
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
