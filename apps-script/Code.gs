/**
 * Pushup-API. Ligger som bundet skript i kalkylarket.
 * OnlyCurrentDoc gör att skriptet bara kommer åt just det här arket, inget annat i Drive.
 * @OnlyCurrentDoc
 */
const SITE = 'https://purpurbc.github.io/pushups/';
const ZONE = 'Europe/Stockholm';
const START = '2027-01-01';
const END = '2027-12-31';
const MAX_COUNT = 2000;
const MAX_PER_DAY = 40;
const PLAYERS = 'Spelare';
const LOG = 'Reggningar';

/** Kör en gång från redigeraren. Går att köra igen utan att skriva över något. */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book.getSheetByName(PLAYERS)) {
    const s = book.insertSheet(PLAYERS);
    s.getRange('A:D').setNumberFormat('@');
    const rows = [['Id', 'Namn', 'Nyckel', 'Personlig länk']];
    ['1', '2'].forEach(function (id) {
      const key = newKey();
      rows.push([id, 'Spelare ' + id, key, SITE + '#' + key]);
    });
    s.getRange(1, 1, 3, 4).setValues(rows);
    s.setFrozenRows(1);
    s.setColumnWidth(4, 720);
  }
  if (!book.getSheetByName(LOG)) {
    const s = book.insertSheet(LOG);
    s.getRange('A:F').setNumberFormat('@');
    s.getRange(1, 1, 1, 6).setValues([['Id', 'Spelare', 'Datum', 'Antal', 'Tidpunkt', 'Borttagen']]);
    s.setFrozenRows(1);
  }
}

function newKey() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function doGet() {
  return json({ ok: false, error: 'nekad' });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 2000) return json({ ok: false, error: 'ogiltig' });
    return json(handle(JSON.parse(raw)));
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: 'fel' });
  }
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function handle(req) {
  if (!req || typeof req.key !== 'string' || !/^[0-9a-f]{64}$/.test(req.key)) return { ok: false, error: 'nekad' };
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const players = book.getSheetByName(PLAYERS);
  const me = rows(players, 4).filter(function (r) { return String(r[2]) === req.key; })[0];
  if (!me) return { ok: false, error: 'nekad' };
  const id = String(me[0]);
  const log = book.getSheetByName(LOG);

  if (req.action !== 'load') {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) return { ok: false, error: 'upptagen' };
    try {
      let error = 'ogiltig';
      if (req.action === 'add') error = add(log, id, req);
      if (req.action === 'remove') error = remove(log, id, req);
      if (req.action === 'rename') error = rename(players, id, req);
      if (error) return { ok: false, error: error };
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }

  // Nycklar skickas aldrig tillbaka.
  return {
    ok: true,
    me: id,
    players: rows(players, 4).map(function (r) { return { id: String(r[0]), name: String(r[1]) }; }),
    entries: rows(log, 6).filter(function (r) { return r[0] && !r[5]; }).map(function (r) {
      return { id: String(r[0]), player: String(r[1]), date: asDay(r[2]), count: Number(r[3]), at: String(r[4]) };
    })
  };
}

function rows(sheet, width) {
  const last = sheet.getLastRow();
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, width).getValues();
}

function dayOf(date) {
  return Utilities.formatDate(date, ZONE, 'yyyy-MM-dd');
}

// Kalkylark kan göra om datumtext till ett datumvärde, till exempel vid handredigering.
function asDay(value) {
  return value instanceof Date ? dayOf(value) : String(value);
}

function validId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
}

function add(log, player, req) {
  const now = new Date();
  if (!validId(req.id)) return 'ogiltig';
  if (typeof req.count !== 'number' || req.count % 1 !== 0 || req.count < 1 || req.count > MAX_COUNT) return 'ogiltigt antal';
  if (typeof req.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(req.date)) return 'ogiltigt datum';
  const parsed = new Date(req.date + 'T12:00:00Z');
  if (isNaN(parsed) || parsed.toISOString().slice(0, 10) !== req.date) return 'ogiltigt datum';
  if (req.date < START || req.date > END || req.date > dayOf(now)) return 'ogiltigt datum';

  const all = rows(log, 6);
  // Samma id igen betyder att telefonen försökte om. Räkna inte dubbelt.
  if (all.some(function (r) { return String(r[0]) === req.id; })) return '';
  const sameDay = all.filter(function (r) { return String(r[1]) === player && asDay(r[2]) === req.date; });
  if (sameDay.length >= MAX_PER_DAY) return 'för många reggningar';

  // Klockslag sparas bara när det är trovärdigt, alltså reggat samma dag.
  const at = new Date(typeof req.at === 'string' ? req.at : NaN);
  const timed = !isNaN(at) && at <= new Date(now.getTime() + 300000) && dayOf(at) === req.date;
  const next = log.getLastRow() + 1;
  if (next > log.getMaxRows()) log.insertRowsAfter(log.getMaxRows(), 100);
  // Textformat först, annars tolkar Kalkylark om datumet.
  log.getRange(next, 1, 1, 6).setNumberFormat('@').setValues([[req.id, player, req.date, String(req.count), timed ? at.toISOString() : '', '']]);
  return '';
}

function remove(log, player, req) {
  if (!validId(req.id)) return 'ogiltig';
  const all = rows(log, 6);
  for (let i = 0; i < all.length; i++) {
    if (String(all[i][0]) === req.id && String(all[i][1]) === player) {
      // Raden ligger kvar i arket så att inget går förlorat.
      if (!all[i][5]) log.getRange(i + 2, 6).setValue(new Date().toISOString());
      return '';
    }
  }
  return 'finns inte';
}

function rename(players, id, req) {
  // Måste börja med en bokstav, så att namnet aldrig kan tolkas som en formel.
  if (typeof req.name !== 'string' || !/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 -]{0,19}$/.test(req.name)) return 'ogiltigt namn';
  const all = rows(players, 4);
  for (let i = 0; i < all.length; i++) {
    if (String(all[i][0]) === id) players.getRange(i + 2, 2).setValue(req.name);
  }
  return '';
}
