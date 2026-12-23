// HA rules and planner. No DOM code here, so it can be tested in Node.
// Days are whole numbers (days since 1 Jan 1970), which avoids time zone shifts.
(function (root) {
  'use strict';

  const WINDOW = 6;    // a pair fits a 7-day window counting the first day as day 1
  const VALIDITY = 14; // expiry = later day of the latest pair + 14
  const LOOKAHEAD = 28;
  const MAX_HORIZON = 400;

  const toDay = iso => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 864e5;
  };
  const toISO = day => new Date(day * 864e5).toISOString().slice(0, 10);
  const weekday = day => new Date(day * 864e5).getUTCDay();
  const isISO = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    !Number.isNaN(toDay(s)) && toISO(toDay(s)) === s;
  const localToday = (now = new Date()) =>
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5;

  // Apply one HA day to { last, expiry }.
  function addHA({ last, expiry }, day) {
    return { last: day, expiry: last !== null && day - last <= WINDOW ? day + VALIDITY : expiry };
  }

  // State after every HA day in `days`.
  function replay(days) {
    return [...new Set(days)].sort((a, b) => a - b).reduce(addHA, { last: null, expiry: null });
  }

  // A day is lapsed if HA has expired by the end of it. Renewing only on the
  // expiry date is also treated as a lapse, which is the cautious reading.
  const isLapsed = (before, after, day) =>
    after.expiry === null || after.expiry <= day || before.expiry === day;

  function status(doneDays, today) {
    const s = replay(doneDays.filter(d => d <= today));
    const current = s.expiry !== null && s.expiry > today;
    let renew = null;
    if (current) {
      const by = Math.min(s.last + WINDOW, s.expiry - 1);
      renew = by >= today ? { sessions: 1, by } : { sessions: 2, by: s.expiry - 1 };
    }
    return { ...s, current, daysLeft: current ? s.expiry - today : 0, renew };
  }

  const inAway = (away, day) => away.some(a => day >= a.from && day <= a.to);

  // model: { today, done[], planned[], cancelled[], weekdays[], away[{from,to}] }, all day numbers
  function schedule(model) {
    const { today } = model;
    const done = new Set(model.done.filter(d => d <= today));
    const planned = new Set(model.planned);
    const cancelled = new Set(model.cancelled);
    const isAway = d => inAway(model.away, d);
    const isUnit = d => model.weekdays.includes(weekday(d)) && !cancelled.has(d) && !isAway(d);
    return {
      isAway,
      isUnit,
      // HA that has happened, or is expected to happen from today on
      isHA: d => done.has(d) || (d >= today && ((planned.has(d) && !isAway(d)) || isUnit(d))),
      canSuggest: d => d >= today && !isAway(d) && !cancelled.has(d),
    };
  }

  function horizon(model) {
    const lastAway = Math.max(model.today, ...model.away.map(a => a.to));
    const lastPlan = Math.max(model.today, ...model.planned);
    return Math.min(Math.max(lastAway, lastPlan) + LOOKAHEAD, model.today + MAX_HORIZON);
  }

  // Walk forward from today. Returns per-day state plus the lapsed periods.
  function forecast(model, extra = [], end = horizon(model)) {
    const plan = schedule(model);
    const extras = new Set(extra);
    let state = replay(model.done.filter(d => d < model.today));
    const days = new Map();
    const lapses = [];
    for (let d = model.today; d <= end; d++) {
      const before = state;
      if (plan.isHA(d) || extras.has(d)) state = addHA(state, d);
      const lapsed = isLapsed(before, state, d);
      days.set(d, { lapsed, last: state.last, expiry: state.expiry, before });
      if (lapsed) {
        const open = lapses[lapses.length - 1];
        if (open && open.to === d - 1) open.to = d;
        else lapses.push({ from: d, to: d });
      }
    }
    return { days, lapses, end };
  }

  // Choose the extra HA days. Priorities, most important first:
  // fewest lapsed days, fewest extra sessions, then comfort (avoid back-to-back
  // days, weekends and leaving it to the very last day).
  const COST = { lapsed: 1e8, extra: 1e4, backToBack: 20, weekend: 3, lastDay: 4 };

  function suggest(model) {
    const plan = schedule(model);
    const end = horizon(model);
    const start = replay(model.done.filter(d => d < model.today));
    let states = [{ ...start, cost: 0, picks: null }];

    for (let d = model.today; d <= end; d++) {
      const next = new Map();
      const keep = (from, state, cost, picks) => {
        if (isLapsed(from, state, d)) cost += COST.lapsed;
        // Forget details that can no longer matter, so equal states merge.
        const last = state.last !== null && d + 1 - state.last <= WINDOW ? state.last : null;
        const expiry = state.expiry !== null && state.expiry > d ? state.expiry : null;
        const key = `${last}|${expiry}`;
        const best = next.get(key);
        if (!best || cost < best.cost) next.set(key, { last, expiry, cost, picks });
      };
      for (const s of states) {
        if (plan.isHA(d)) {
          keep(s, addHA(s, d), s.cost, s.picks);
          continue;
        }
        keep(s, s, s.cost, s.picks);
        if (plan.canSuggest(d)) {
          let cost = s.cost + COST.extra;
          if (s.last === d - 1 || plan.isHA(d + 1)) cost += COST.backToBack;
          if (weekday(d) % 6 === 0) cost += COST.weekend;
          if (s.last === d - WINDOW || s.expiry === d + 1) cost += COST.lastDay;
          keep(s, addHA(s, d), cost, { day: d, prev: s.picks });
        }
      }
      states = [...next.values()];
    }

    const best = states.reduce((a, b) => (b.cost < a.cost ? b : a));
    const days = [];
    for (let p = best.picks; p; p = p.prev) days.unshift(p.day);
    const result = forecast(model, days, end);
    return { days, forecast: result, lapses: result.lapses, end };
  }

  const api = { WINDOW, VALIDITY, toDay, toISO, weekday, isISO, localToday, replay, status,
    schedule, horizon, forecast, suggest };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HA = api;
})(globalThis);
