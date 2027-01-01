import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { summarize, target, byTime, merge, dayOf } from '../docs/rules.js';
import { fakeApi } from './fake-sheet.mjs';

const log = (date, count, at = '') => ({ date, count, at });

test('målet börjar på 50 och ökar med 1 per dag', () => {
  assert.equal(target('2027-01-01'), 50);
  assert.equal(target('2027-01-02'), 51);
  assert.equal(target('2027-03-29'), 137); // över sommartidsskiftet
  assert.equal(target('2027-12-31'), 414);
});
test('dagens mål blir inte skuld förrän dagen är slut', () => {
  const r = summarize([], '2027-01-01');
  assert.deepEqual([r.debt, r.unlogged, r.days[0].status], [0, 0, 'idag']);
});
test('missad dag blir skuld, extra betalar äldsta först', () => {
  const r = summarize([log('2027-01-02', 30), log('2027-01-03', 112)], '2027-01-04');
  assert.deepEqual(r.days.map(d => d.status), ['ikapp', 'delvis', 'klar', 'idag']);
  assert.deepEqual([r.debt, r.paid, r.over, r.unlogged, r.streak], [11, 60, 60, 1, 1]);
});
test('extra i förväg minskar inte kommande dagar', () => {
  const r = summarize([log('2027-01-01', 200)], '2027-01-03');
  assert.deepEqual([r.debt, r.over, r.paid], [51, 150, 0]);
});
test('reggning i efterhand tar bort skulden', () => {
  assert.equal(summarize([log('2027-01-01', 50)], '2027-01-02').debt, 0);
});
test('tid på dygnet räknas i svensk tid', () => {
  assert.equal(byTime([log('2027-07-01', 10, '2027-07-01T17:30:00Z')])[6], 10);
  assert.equal(byTime([log('2027-01-01', 10)]).reduce((a, b) => a + b), 0);
});
test('kön läggs ovanpå serverns data utan dubbletter', () => {
  const e = { id: 'a', player: '1', date: '2027-01-01', count: 5, at: '' };
  assert.equal(merge([e], [{ action: 'add', ...e }], '1').length, 1);
  assert.equal(merge([e], [{ action: 'remove', id: 'a' }], '1').length, 0);
});

const api = fakeApi(), [k1, k2] = api.keys, today = dayOf(new Date());
const add = (o = {}) => ({ key: k1, action: 'add', id: randomUUID(), date: today, count: 10, at: new Date().toISOString(), ...o });

test('API: utan rätt nyckel får man ingenting', () => {
  for (const key of [undefined, '', 'x', '0'.repeat(64), k1.toUpperCase() + ' ', { a: 1 }, [k1], 'Nyckel'])
    assert.deepEqual(api.post({ key, action: 'load' }), { ok: false, error: 'nekad' });
});
test('API: nycklar läcker aldrig i svaret', () => {
  const text = JSON.stringify(api.post({ key: k1, action: 'load' }));
  assert.ok(!text.includes(k1) && !text.includes(k2));
});
test('API: samma reggning två gånger räknas en gång', () => {
  const op = add(); api.post(op);
  assert.equal(api.post(op).entries.filter(e => e.id === op.id).length, 1);
});
test('API: datum kommer tillbaka som text, även om arket gjort om dem', () => {
  const op = add(); api.post(op);
  assert.equal(api.post({ key: k1, action: 'load' }).entries.find(e => e.id === op.id).date, today);
  const old = randomUUID();
  api.sheets.Reggningar.appendRow([old, '1', '2027-01-01', '5', '', '']);
  assert.equal(api.post({ key: k1, action: 'load' }).entries.find(e => e.id === old).date, '2027-01-01');
});
test('API: avvisar felaktiga värden', () => {
  for (const o of [{ count: 0 }, { count: -5 }, { count: 1.5 }, { count: 2001 }, { count: '10' }, { count: NaN }, { date: '2026-12-31' }, { date: '2027-02-30' }, { date: '2099-01-01' }, { date: '=1+1' }, { id: '=HYPERLINK()' }])
    assert.equal(api.post(add(o)).ok, false, JSON.stringify(o));
  assert.equal(JSON.parse(api.raw('{trasig')).ok, false);
  assert.equal(JSON.parse(api.raw('x'.repeat(3000))).ok, false);
});
test('API: man kan bara ta bort sina egna, och raden finns kvar i arket', () => {
  const op = add(); api.post(op);
  assert.equal(api.post({ key: k2, action: 'remove', id: op.id }).ok, false);
  assert.ok(!api.post({ key: k1, action: 'remove', id: op.id }).entries.some(e => e.id === op.id));
  assert.ok(api.sheets.Reggningar.cells.some(r => r[0] === op.id && r[5]));
});
test('API: man reggar alltid som sig själv', () => {
  const op = add({ key: k2, player: '1' });
  assert.equal(api.post(op).entries.find(e => e.id === op.id).player, '2');
});
test('API: namn kan inte bli formler', () => {
  assert.equal(api.post({ key: k1, action: 'rename', name: '=IMPORTDATA("x")' }).ok, false);
  assert.equal(api.post({ key: k1, action: 'rename', name: 'Åsa-Li' }).players[0].name, 'Åsa-Li');
});
test('API: setup igen byter inte nycklar', () => { api.setup(); assert.equal(api.post({ key: k1, action: 'load' }).ok, true); });
test('API: tak per dag', () => {
  let last; for (let i = 0; i < 45; i++) last = api.post(add({ key: k2 }));
  assert.equal(last.error, 'för många reggningar');
});
