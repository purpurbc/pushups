// Kör widgetskriptet mot ett låtsas-Scriptable. Ger tillbaka trädet av texter, staplar och knappar.
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

export async function runWidget(code, { post, files = {}, family = 'medium', action = null, now = null, offline = false, old = false }) {
  const calls = [];
  class Box {
    constructor(type) { this.type = type; this.kids = []; }
    add(k) { this.kids.push(k); return k; }
    addText(text) { return this.add({ type: 'text', text, centerAlignText() {} }); }
    addSpacer(n) { return this.add({ type: 'spacer', n }); }
    addImage(image) { return this.add({ type: 'image', image }); }
    addStack() { const b = new Box('stack'); if (!old) b.setAction = (title, o) => { b.action = o.id; }; return this.add(b); }
    layoutVertically() { this.vertical = true; }
    centerAlignContent() { this.align = 'center'; }
    bottomAlignContent() { this.align = 'flex-end'; }
    setPadding(...p) { this.padding = p; }
    async presentMedium() { shown = this; }
  }
  let shown = null;
  const font = (size, weight) => ({ size, weight });
  const sandbox = {
    console, Intl, URL,
    FileManager: { local: () => ({ documentsDirectory: () => '/d', joinPath: (a, b) => a + '/' + b, fileExists: f => f in files, readString: f => files[f], writeString: (f, s) => { files[f] = s; } }) },
    Request: class { constructor(url) { this.url = url; } async loadJSON() { if (offline) throw new Error('offline'); const op = JSON.parse(this.body); calls.push(op.action); return post(op); } },
    DrawContext: class { constructor() { this.paths = []; } addPath(p) { this.p = p; } setStrokeColor(c) { this.c = c; } setLineWidth(w) { this.w = w; } strokePath() { this.paths.push({ d: this.p.d, c: this.c, w: this.w }); } getImage() { return { size: this.size, paths: this.paths }; } },
    Path: class { constructor() { this.d = ''; } move(p) { this.d += `M${p.x} ${p.y}`; } addLine(p) { this.d += `L${p.x} ${p.y}`; } },
    Point: class { constructor(x, y) { this.x = x; this.y = y; } }, Size: class { constructor(w, h) { this.width = w; this.height = h; } },
    Color: class C { constructor(hex, a = 1) { this.hex = hex; this.a = a; } static white() { return new C('ffffff'); } },
    Font: { systemFont: s => font(s, 400), mediumSystemFont: s => font(s, 500), semiboldSystemFont: s => font(s, 600), boldSystemFont: s => font(s, 700), heavySystemFont: s => font(s, 800) },
    UUID: { string: () => randomUUID().toUpperCase() },
    ListWidget: class extends Box { constructor() { super('widget'); this.vertical = true; } },
    Script: { setWidget: w => { shown = w; }, complete() {} },
    args: { widgetAction: action && { id: action } }, config: { widgetFamily: family, runsInWidget: family !== null },
  };
  const ctx = vm.createContext(sandbox);
  if (now) vm.runInContext(`{ const R = Date; globalThis.Date = class extends R { constructor(...a) { super(...(a.length ? a : [${now}])); } static now() { return ${now}; } }; }`, ctx);
  await vm.runInContext(`(async () => {${code}\n})()`, ctx);
  const texts = [], actions = [];
  (function walk(b) { if (b.text) texts.push(b.text); if (b.action) actions.push(b.action); (b.kids || []).forEach(walk); })(shown);
  return { widget: shown, texts, button: actions[0], calls, files };
}
