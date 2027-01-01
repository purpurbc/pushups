// Alla regler för utmaningen. Rena funktioner, testas i tests/.
export const START = '2027-01-01';
export const END = '2027-12-31';
export const FIRST = 50;
const ZONE = 'Europe/Stockholm';

const toMs = d => Date.parse(d + 'T00:00:00Z');
export const addDays = (d, n) => new Date(toMs(d) + n * 864e5).toISOString().slice(0, 10);
export const dayNo = d => Math.round((toMs(d) - toMs(START)) / 864e5) + 1;
export const target = d => FIRST + dayNo(d) - 1;
export const weekday = d => (new Date(toMs(d)).getUTCDay() + 6) % 7; // 0 = måndag
export const dayOf = when => new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(when);
export const hourOf = iso => Number(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));
export const clampDay = d => (d < START ? START : d > END ? END : d);

/**
 * Status per dag:
 *  klar    målet nått på dagen
 *  ikapp   missat, men skulden är betald med extra pushups en annan dag
 *  delvis  påbörjad men skuld kvar
 *  missad  inget reggat och skuld kvar
 *  idag    dagen pågår
 */
export function summarize(entries, today) {
  const last = clampDay(today);
  const sums = new Map();
  for (const e of entries) sums.set(e.date, (sums.get(e.date) || 0) + e.count);

  const days = [];
  const debts = [];
  let paid = 0, over = 0;
  for (let d = START; d <= last; d = addDays(d, 1)) {
    const goal = target(d), done = sums.get(d) || 0;
    const day = { date: d, goal, done, owed: 0, logged: sums.has(d) };
    days.push(day);
    let extra = Math.max(0, done - goal);
    over += extra;
    // Extra pushups betalar äldsta skulden först. Det går inte att jobba i förväg.
    while (extra > 0 && debts.length) {
      const pay = Math.min(extra, debts[0].owed);
      debts[0].owed -= pay; extra -= pay; paid += pay;
      if (!debts[0].owed) debts.shift();
    }
    if (done < goal && d < today) { day.owed = goal - done; debts.push(day); }
  }
  for (const day of days) {
    day.status = day.done >= day.goal ? 'klar'
      : day.date >= today ? 'idag'
      : !day.owed ? 'ikapp'
      : day.done ? 'delvis' : 'missad';
  }

  const past = days.filter(d => d.date < today);
  const total = days.reduce((a, d) => a + d.done, 0);
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].status === 'idag') continue;
    if (days[i].status !== 'klar') break;
    streak++;
  }
  const best = days.reduce((a, d) => (d.done > a.done ? d : a), days[0]);
  return {
    days, total, over, paid, streak, best,
    debt: debts.reduce((a, d) => a + d.owed, 0),
    unlogged: past.filter(d => !d.logged).length,
    cleared: days.filter(d => d.status === 'klar').length,
    average: total / days.length,
  };
}

/** Antal pushups per tretimmarsblock. Bara reggningar som har klockslag. */
export function byTime(entries) {
  const slots = Array(8).fill(0);
  for (const e of entries) if (e.at) slots[Math.floor(hourOf(e.at) / 3)] += e.count;
  return slots;
}

/** Lägger ihop serverns data med det som ännu inte hunnit skickas. */
export function merge(entries, outbox, me) {
  const byId = new Map(entries.map(e => [e.id, e]));
  for (const op of outbox) {
    if (op.action === 'add') byId.set(op.id, { id: op.id, player: me, date: op.date, count: op.count, at: op.at, pending: true });
    if (op.action === 'remove') byId.delete(op.id);
  }
  return [...byId.values()];
}
