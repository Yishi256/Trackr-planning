const test = require('node:test');
const assert = require('node:assert/strict');
const HA = require('../js/engine.js');
const HOLIDAYS = require('../js/holidays.js');

const D = HA.toDay;
const iso = days => days.map(HA.toISO);
const model = (today, o = {}) => ({
  today: D(today), weekdays: o.weekdays || [],
  done: (o.done || []).map(D), planned: (o.planned || []).map(D), holidays: (o.holidays || []).map(D), cancelled: (o.cancelled || []).map(D),
  away: (o.away || []).map(([from, to]) => ({ from: D(from), to: D(to) })),
});
const DEC = ['2026-12-04', '2026-12-09', '2026-12-16', '2026-12-18'];

test('matches the Trackr screenshot', () => {
  const s = HA.status(DEC.map(D), D('2026-12-22'));
  assert.equal(s.current, true);
  assert.equal(HA.toISO(s.expiry), '2027-01-01');
  assert.equal(s.daysLeft, 10);
  assert.deepEqual(s.renew, { sessions: 1, by: D('2026-12-24') });
});

test('6 days apart is a pair, 7 is not', () => {
  assert.equal(HA.replay([100, 106]).expiry, 120);
  assert.equal(HA.replay([100, 107]).expiry, null);
  assert.equal(HA.replay([100, 100]).expiry, null, 'two activities on one day are one HA day');
});

test('a fresh pair renews after the window closes', () => {
  const s = HA.status(DEC.map(D), D('2026-12-26'));
  assert.deepEqual(s.renew, { sessions: 2, by: D('2027-01-01') });
  assert.equal(HA.toISO(HA.replay([...DEC, '2026-12-27', '2026-12-30'].map(D)).expiry), '2027-01-13');
});

test('current on the expiry date, lapsed the day after; future done days are ignored', () => {
  assert.equal(HA.status(DEC.map(D), D('2027-01-01')).current, true);
  assert.equal(HA.status(DEC.map(D), D('2027-01-02')).current, false);
  assert.equal(HA.status([100, 103], 101).expiry, null);
});

test('local date is used for today, and dates cross years and leap days', () => {
  assert.equal(HA.toISO(HA.localToday(new Date(2026, 11, 31, 0, 5))), '2026-12-31');
  assert.equal(HA.toISO(D('2026-12-31') + 1), '2027-01-01');
  assert.equal(HA.toISO(D('2028-02-28') + 1), '2028-02-29');
  assert.equal(HA.isISO('2026-02-30'), false);
  assert.equal(HA.isISO('nonsense'), false);
});

test('regular unit days need no extras; cancelling can create a gap', () => {
  const base = { done: DEC, weekdays: [3] };
  assert.equal(HA.forecast(model('2026-12-22', { done: DEC, weekdays: [3, 5] })).lapses.length, 0);
  const wedFri = { done: DEC, weekdays: [3, 5] };
  assert.deepEqual(HA.suggest(model('2026-12-22', wedFri)).days, []);
  const off = { ...wedFri, cancelled: ['2026-12-23', '2026-12-25', '2026-12-30'] };
  assert.ok(HA.forecast(model('2026-12-22', off)).lapses.length > 0);
  const fix = HA.suggest(model('2026-12-22', off));
  assert.equal(fix.lapses.length, 0);
  assert.equal(fix.days.length, 1);
  // Weekly sessions alone are 7 days apart, so they never form a pair.
  assert.ok(HA.forecast(model('2026-12-22', base)).lapses.length > 0);
});

test('short leave can be covered before and after', () => {
  const m = model('2026-12-22', { done: DEC, weekdays: [3, 5], cancelled: ['2026-12-25'],
    away: [['2026-12-28', '2027-01-06']] });
  const r = HA.suggest(m);
  assert.equal(r.lapses.length, 0);
  assert.ok(r.days.some(d => d < D('2026-12-28')) && r.days.some(d => d > D('2027-01-06')), iso(r.days).join());
  for (const d of r.days) assert.ok(!(d >= D('2026-12-28') && d <= D('2027-01-06')));
});

test('long leave lapses for as short as possible, then recovers in two days', () => {
  const r = HA.suggest(model('2026-12-22', { done: DEC, away: [['2026-12-28', '2027-01-31']] }));
  assert.equal(HA.toISO(r.lapses[0].from), '2027-01-11'); // last HA 27 Dec, expires 10 Jan
  assert.equal(r.lapses.length, 1);
  assert.deepEqual(iso(r.days.filter(d => d > D('2027-01-31')).slice(0, 2)), ['2027-02-01', '2027-02-02']);
});

test('someone with no HA is told how to start', () => {
  const r = HA.suggest(model('2026-12-22'));
  assert.deepEqual(iso(r.days.slice(0, 2)), ['2026-12-22', '2026-12-23']);
});

test('planner is as good as trying every combination', () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 25; run++) {
    const today = 20000 + rnd(7);
    const pick = (n, f) => Array.from({ length: n }, f);
    // Blocking all but a 12-day stretch keeps the exhaustive search small.
    const m = { today, weekdays: pick(rnd(3), () => rnd(7)), holidays: pick(rnd(3), () => today + rnd(12)), cancelled: [], planned: [],
      done: pick(rnd(6), () => today - 1 - rnd(16)),
      away: [{ from: today + 12, to: today + 40 }] };
    if (rnd(2)) { const f = today + rnd(9); m.away.push({ from: f, to: f + rnd(5) }); }
    // Close off everything after the first leave by cancelling it.
    for (let d = today + 41; d <= today + 80; d++) m.cancelled.push(d);

    const plan = HA.schedule(m);
    const free = pick(12, (_, i) => today + i).filter(d => plan.canSuggest(d) && !plan.isHA(d));
    const lapsed = extra => HA.forecast(m, extra).lapses.reduce((n, l) => n + l.to - l.from + 1, 0);
    let best = [Infinity, Infinity];
    for (let mask = 0; mask < 1 << free.length; mask++) {
      const extra = free.filter((_, i) => mask >> i & 1);
      const c = [lapsed(extra), extra.length];
      if (c[0] < best[0] || (c[0] === best[0] && c[1] < best[1])) best = c;
    }
    const got = HA.suggest(m);
    assert.deepEqual([lapsed(got.days), got.days.length], best, `run ${run}`);
  }
});

test('HA on the expiry date renews it when it completes a pair', () => {
  const done = [...DEC, '2026-12-28'];
  const s = HA.status(done.map(D), D('2027-01-01'));
  assert.deepEqual([s.current, s.daysLeft, s.renew.by, s.renew.sessions], [true, 0, D('2027-01-01'), 1]);
  const f = HA.forecast(model('2026-12-29', { done, planned: ['2027-01-01'] }));
  assert.equal(HA.toISO(f.lapses[0].from), '2027-01-16'); // renewed to 15 Jan, no gap on 1 or 2 Jan
  // Without another HA in the 6 days before, one session is not a pair.
  const alone = HA.forecast(model('2026-12-29', { done: DEC, planned: ['2027-01-01'] }));
  assert.equal(HA.toISO(alone.lapses[0].from), '2027-01-02');
});

test('no HA on public holidays', () => {
  const holidays = Object.keys(HOLIDAYS);
  const m = model('2026-12-22', { done: DEC, weekdays: [5], planned: ['2026-12-25'], holidays });
  const plan = HA.schedule(m);
  assert.equal(plan.isHA(D('2026-12-25')), false);
  assert.equal(plan.isHA(D('2027-01-08')), true);
  const r = HA.suggest(model('2026-12-22', { done: DEC, holidays }));
  assert.ok(r.days.every(d => !HOLIDAYS[HA.toISO(d)]));
  const past = HA.forecast(model('2026-12-27', { done: ['2026-12-24', '2026-12-25'], holidays }));
  assert.equal(past.lapses[0].from, D('2026-12-27'), 'HA entered on a holiday does not count');
});

test('holiday list is valid and Sundays have a Monday off', () => {
  for (const d of Object.keys(HOLIDAYS)) {
    assert.ok(HA.isISO(d), d);
    if (HA.weekday(D(d)) === 0) assert.ok(HOLIDAYS[HA.toISO(D(d) + 1)], d);
  }
});

test('HA the day after expiry is too late to avoid a lapse', () => {
  // 16 + 18 Dec expires 1 Jan; 28 Dec + 2 Jan is a pair, but one day late.
  const m = model('2026-12-29', { done: [...DEC, '2026-12-28'], planned: ['2027-01-02'] });
  assert.deepEqual(HA.forecast(m).lapses[0], { from: D('2027-01-02'), to: D('2027-01-02') });
  // The planner must fix it, including when New Year's Day is a holiday.
  const r = HA.suggest({ ...m, holidays: [D('2027-01-01')] });
  assert.equal(r.lapses.length, 0);
  assert.ok(r.days[0] <= D('2026-12-31'));
});

test('the expiry date is used only when nothing earlier works', () => {
  const m = model('2026-12-22', { done: DEC, weekdays: [3, 5], holidays: Object.keys(HOLIDAYS),
    away: [['2026-12-28', '2027-01-06']] });
  assert.deepEqual(iso(HA.suggest(m).days), ['2026-12-27', '2027-01-07']);
  // Away until the day before: 9 and 10 Jan are the only days left, and 10 Jan is the expiry.
  const tight = HA.suggest(model('2026-12-22', { done: DEC, away: [['2026-12-28', '2027-01-08']] }));
  assert.equal(tight.lapses.length, 0);
  assert.deepEqual(iso(tight.days.filter(d => d > D('2027-01-08')).slice(0, 2)), ['2027-01-09', '2027-01-10']);
});
