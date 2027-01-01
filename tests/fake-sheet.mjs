// Kör den riktiga Code.gs mot ett kalkylark i minnet.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

/** skew: hur många millisekunder fram klockan ska gå, så att demodagar går att regga på. */
export function fakeApi(skew = 0) {
  const sheets = {};
  const make = name => {
    const cells = [];
    const sheet = {
      cells, setFrozenRows() {}, setColumnWidth() {},
      getLastRow: () => cells.length,
      // Kalkylark gör om datumtext till datum när cellen inte uttryckligen är text.
      appendRow: r => { cells.push(r.map(v => (/^\d{4}-\d\d-\d\d$/.test(v) ? vm.runInContext(`new Date('${v}T00:00:00+01:00')`, ctx) : v))); },
      getMaxRows: () => 3, insertRowsAfter() { sheet.grown = true; },
      getRange(r, c, nr = 1, nc = 1) {
        if (typeof r === 'string') return { setNumberFormat() {} };
        return {
          setNumberFormat() { return this; },
          getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cells[r - 1 + i]?.[c - 1 + j] ?? '')),
          setValues: v => v.forEach((row, i) => { cells[r - 1 + i] = [...row]; }),
          setValue: v => { cells[r - 1][c - 1] = v; },
        };
      },
    };
    return (sheets[name] = sheet);
  };
  const ctx = vm.createContext({
    console: { error() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: make }), flush() {} },
    Utilities: { getUuid: randomUUID, formatDate: (d, zone) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => t }) },
  });
  if (skew) vm.runInContext(`{ const Real = Date; globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + ${skew}])); } }; }`, ctx);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);
  ctx.setup();
  return {
    sheets, keys: sheets.Spelare.cells.slice(1).map(r => r[2]),
    raw: body => ctx.doPost({ postData: { contents: body } }),
    post: req => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(req) } })),
    setup: () => ctx.setup(),
  };
}
