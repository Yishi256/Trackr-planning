{
  const { toDay, toISO, weekday } = HA;
  const $ = id => document.getElementById(id);
  const KEY = 'ha-planner-v1';
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  const LABELS = ['Holiday', 'Leave', 'Off', 'Other'];

  // ---------- Dates as text ----------
  const parts = day => {
    const d = new Date(day * 864e5);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
  };
  const short = day => { const p = parts(day); return `${p.d} ${MONTHS[p.m].slice(0, 3)}`; };
  const full = day => `${DOW[weekday(day)]} ${short(day)}${parts(day).y === parts(today).y ? '' : ' ' + parts(day).y}`;
  const range = (a, b) => (a === b ? full(a) : `${full(a)} to ${full(b)}`);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ---------- State ----------
  let today = HA.localToday();
  const empty = () => ({ done: [], planned: [], cancelled: [], weekdays: [], away: [], example: false });

  function exampleState() {
    // Real dates near Dec 2026; moved on by whole weeks later so it never looks stale.
    const shift = Math.floor((today - toDay('2026-12-22')) / 7) * 7;
    const at = iso => toISO(toDay(iso) + shift);
    return {
      done: ['2026-12-04', '2026-12-09', '2026-12-16', '2026-12-18'].map(at),
      planned: [], cancelled: [at('2026-12-25')], weekdays: [3, 5],
      away: [{ from: at('2026-12-28'), to: at('2027-01-06'), label: 'Holiday' }],
      example: true,
    };
  }

  // Saved data may be old or damaged, so keep only what is valid.
  function clean(raw) {
    const dates = v => [...new Set((Array.isArray(v) ? v : []).filter(HA.isISO))].sort();
    return {
      done: dates(raw?.done), planned: dates(raw?.planned), cancelled: dates(raw?.cancelled),
      weekdays: (Array.isArray(raw?.weekdays) ? raw.weekdays : []).filter(n => Number.isInteger(n) && n >= 0 && n < 7),
      away: (Array.isArray(raw?.away) ? raw.away : [])
        .filter(a => HA.isISO(a?.from) && HA.isISO(a?.to) && a.from <= a.to)
        .map(a => ({ from: a.from, to: a.to, label: LABELS.includes(a.label) ? a.label : 'Other' })),
      example: raw?.example === true,
    };
  }

  function load() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) return clean(JSON.parse(saved));
    } catch { /* storage blocked or damaged: start with the example */ }
    return exampleState();
  }

  let state = load();
  let undoStack = [];
  let month = { y: parts(today).y, m: parts(today).m };
  let editing = null; // index of the days-away range in the form
  let openDay = null;

  function commit(change) {
    undoStack = [...undoStack.slice(-29), JSON.stringify(state)];
    change(state);
    state = clean(state);
    save();
    render();
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      $('notice').hidden = true;
    } catch {
      $('notice').textContent = 'This browser is blocking storage, so your dates will be lost when you close the page.';
      $('notice').hidden = false;
    }
  }

  const model = () => ({
    today,
    done: state.done.map(toDay), planned: state.planned.map(toDay), cancelled: state.cancelled.map(toDay),
    weekdays: state.weekdays,
    away: state.away.map(a => ({ from: toDay(a.from), to: toDay(a.to), label: a.label })),
  });

  // Take one day out of every days-away range, splitting ranges if needed.
  function freeDay(s, day) {
    s.away = s.away.flatMap(a => {
      const from = toDay(a.from), to = toDay(a.to);
      if (day < from || day > to) return [a];
      return [[from, day - 1], [day + 1, to]].filter(([f, t]) => f <= t)
        .map(([f, t]) => ({ ...a, from: toISO(f), to: toISO(t) }));
    });
  }

  function setDay(day, kind) {
    commit(s => {
      const iso = toISO(day);
      for (const k of ['done', 'planned', 'cancelled']) s[k] = s[k].filter(d => d !== iso);
      freeDay(s, day);
      if (kind === 'away') s.away.push({ from: iso, to: iso, label: 'Other' });
      else if (kind) s[kind].push(iso);
    });
  }

  function kindOf(day, m) {
    const plan = HA.schedule(m);
    if (m.done.includes(day)) return 'done';
    if (plan.isAway(day)) return 'away';
    if (m.cancelled.includes(day)) return 'cancelled';
    if (m.planned.includes(day)) return 'planned';
    return plan.isUnit(day) ? 'unit' : '';
  }

  // ---------- Views ----------
  let result; // latest suggestion, shared by the views

  function render() {
    const m = model();
    result = HA.suggest(m);
    const asPlanned = HA.forecast(m);
    renderStatus(m, asPlanned);
    renderConfirm(m);
    renderCalendar(m, asPlanned);
    renderPlan(m, asPlanned);
    renderAway();
    renderWeekdays();
    $('sample').hidden = !state.example;
    $('undo').disabled = !undoStack.length;
    if (openDay !== null) renderDay(openDay, m);
  }

  function renderStatus(m, f) {
    const s = HA.status(m.done, today);
    let title, text;
    if (s.current) {
      title = `${s.daysLeft === 1 ? 'day' : 'days'} of HA left`;
      text = `Expires ${full(s.expiry)}. ` + (s.renew.sessions === 1
        ? `Do your next HA by <mark>${full(s.renew.by)}</mark> to renew it.`
        : `To renew it, do 2 HA days within 7 days, finishing by <mark>${full(s.renew.by)}</mark>.`);
    } else {
      title = s.expiry === null ? 'HA not started' : `HA lapsed on ${full(s.expiry)}`;
      const by = s.last === null ? null : s.last + HA.WINDOW;
      text = by !== null && by >= today && s.last <= today
        ? `You have one HA day. Do another by <mark>${full(by)}</mark> to become current.`
        : 'Do 2 HA days within 7 days to become current.';
      if (s.expiry === null && !m.done.length) text += ' Done some already? Tap those dates in the calendar.';
    }
    const gap = f.lapses.find(l => l.from > today);
    if (s.current) {
      text += gap ? ` On your current plan it lapses on ${full(gap.from)}.`
        : ` Your current plan keeps it going to at least ${full(f.end)}.`;
    }
    $('status').innerHTML = `<div class="big">${s.current ? s.daysLeft : '0'}</div>
      <div><h2>${title}</h2><p>${text}</p></div>`;
  }

  // Past planned or unit days that were never marked, since the last HA done.
  function renderConfirm(m) {
    const plan = HA.schedule(m);
    const lastDone = Math.max(today - 14, ...m.done.filter(d => d < today));
    const days = [];
    for (let d = lastDone + 1; d < today; d++) {
      if (!m.done.includes(d) && !plan.isAway(d) && (m.planned.includes(d) || plan.isUnit(d))) days.push(d);
    }
    $('confirm').hidden = !days.length;
    $('confirm').innerHTML = `<h3>Did you do HA on ${days.length > 1 ? 'these days' : 'this day'}?</h3>
      <p>Until you confirm, it isn’t counted.</p>
      <ul>${days.map(d => `<li><span>${full(d)}</span>
        <button data-set="done" data-day="${d}">Yes, done</button>
        <button data-set="cancelled" data-day="${d}">No</button></li>`).join('')}</ul>`;
  }

  function renderCalendar(m, f) {
    $('month').textContent = `${MONTHS[month.m]} ${month.y}`;
    const first = Date.UTC(month.y, month.m, 1) / 864e5;
    const next = Date.UTC(month.y, month.m + 1, 1) / 864e5;
    const start = first - weekday(first);
    const end = next - 1 + (6 - weekday(next - 1));
    const lapseStarts = new Set(f.lapses.map(l => l.from).filter(d => d > today));
    const text = { done: ['Done', 'HA done'], planned: ['Plan', 'Planned HA'], unit: ['Unit', 'Unit HA'],
      cancelled: ['No HA', 'No unit HA'], away: ['Away', 'Away'], suggested: ['Try', 'Suggested'] };

    let html = DOW.map(d => `<div class="dow">${d}</div>`).join('');
    for (let d = start; d <= end; d++) {
      let kind = kindOf(d, m);
      const unmarked = d < today && (kind === 'unit' || kind === 'planned');
      if (result.days.includes(d)) kind = 'suggested';
      if (unmarked) kind = '';
      const lapsed = f.days.get(d)?.lapsed;
      const expiry = lapseStarts.has(d);
      const label = [full(d), d === today && 'today', kind && text[kind][1], unmarked && 'not marked as done',
        lapsed && (expiry ? 'HA expires on your current plan' : 'HA lapsed on your current plan')].filter(Boolean).join(', ');
      html += `<button class="cell ${kind} ${lapsed ? 'lapsed' : ''} ${d === today ? 'today' : ''} ${d < first || d >= next ? 'other' : ''}"
        data-open="${d}" aria-label="${label}"><b>${parts(d).d}</b>${kind ? `<span class="short">${text[kind][0]}</span><span class="long">${text[kind][1]}</span>` : ''}${expiry ? '<span class="expiry">Expiry</span>' : ''}</button>`;
    }
    const focused = document.activeElement?.dataset?.open;
    $('grid').innerHTML = html;
    if (focused) $('grid').querySelector(`[data-open="${focused}"]`)?.focus();
  }

  function renderPlan(m, f) {
    const { days, lapses } = result;
    const plan = HA.schedule(m);
    const lapsedDays = lapses.reduce((n, l) => n + l.to - l.from + 1, 0);
    const steps = days.map(d => {
      const { before, expiry } = result.forecast.days.get(d);
      const paired = before.last !== null && d - before.last <= HA.WINDOW;
      let partner = null; // the next HA day that completes a new pair
      for (let n = d + 1; n <= d + HA.WINDOW && !partner; n++) if (plan.isHA(n) || days.includes(n)) partner = n;
      const trip = m.away.filter(a => a.from > d && a.from - d <= HA.WINDOW).sort((a, b) => a.from - b.from)[0];
      const back = m.away.some(a => a.to < d && d - a.to <= HA.WINDOW);
      const when = trip ? `Before your ${trip.label === 'Other' ? 'days away' : trip.label.toLowerCase()}. ` : back ? 'After you’re back. ' : '';
      const why = paired
        ? `Pairs with HA on ${full(before.last)}, so HA lasts until ${full(expiry)}.`
        : `Starts a new pair${partner ? ` with HA on ${full(partner)}` : ', so do another HA within 7 days'}.`;
      return `<li><strong>${full(d)}</strong><p>${when}${why}</p>
        <div class="row"><button data-set="planned" data-day="${d}">Add</button>
        <button data-set="away" data-day="${d}">Can’t do this day</button></div></li>`;
    });

    let verdict;
    if (!lapses.length) {
      verdict = days.length
        ? `Add ${count(days.length, 'HA day')} and your HA won’t lapse through ${full(result.end)}.`
        : `You’re covered. Your planned HA keeps you current through ${full(result.end)}.`;
    } else {
      const l = lapses[0];
      const back = l.to < result.end ? l.to : null;
      const now = l.from === today;
      const isHA = d => plan.isHA(d) || days.includes(d);
      verdict = (now ? 'Your HA isn’t current now. ' : `A lapse can’t be avoided: HA expires ${full(l.from)}. `) +
        (back !== null ? `The soonest you can be current is ${full(isHA(back + 1) ? back + 1 : back)}.` : '') +
        (lapses.length > 1 ? ` In all, ${count(lapsedDays, 'day')} lapsed.` : '') +
        (days.length ? ' This plan keeps the gap as short as possible.' : '');
    }

    const trips = m.away.filter(a => a.to >= today && a.to <= result.end).sort((a, b) => a.from - b.from).map(a => {
      let lapse = null;
      for (let d = Math.max(a.from, today); d <= a.to && lapse === null; d++) if (result.forecast.days.get(d).lapsed) lapse = d;
      return `<li>${a.label}, ${range(a.from, a.to)}: ${lapse === null ? 'HA stays current' : `<span class="bad">HA lapsed from ${full(lapse)}</span>`}</li>`;
    });

    $('plan').innerHTML = `<p class="verdict ${lapses.length ? 'bad' : ''}">${verdict}</p>
      ${steps.length ? `<ul class="steps">${steps.join('')}</ul><button class="primary" id="accept">Add ${days.length === 1 ? 'it' : `all ${days.length}`} to my plan</button>` : ''}
      ${trips.length ? `<div class="trips"><h3>${days.length ? 'With this plan' : 'While you’re away'}</h3><ul>${trips.join('')}</ul></div>` : ''}`;
  }

  function renderAway() {
    const rows = state.away.map((a, i) => ({ ...a, i })).sort((a, b) => a.from.localeCompare(b.from));
    $('away-list').innerHTML = rows.map(a => {
      const from = toDay(a.from), to = toDay(a.to);
      return `<li><span>${range(from, to)}<small>${a.label}, ${count(to - from + 1, 'day')}</small></span>
        <button data-edit="${a.i}" aria-label="Edit ${a.label} ${range(from, to)}">Edit</button>
        <button data-delete="${a.i}" aria-label="Delete ${a.label} ${range(from, to)}">Delete</button></li>`;
    }).join('') || '<li>No days away yet.</li>';
  }

  function renderWeekdays() {
    const focused = document.activeElement?.dataset?.weekday;
    $('weekdays').innerHTML = DOW.map((d, i) =>
      `<button data-weekday="${i}" aria-pressed="${state.weekdays.includes(i)}">${d}</button>`).join('');
    if (focused) $('weekdays').children[focused].focus();
  }

  function renderDay(day, m = model()) {
    const kind = kindOf(day, m);
    const usual = m.weekdays.includes(weekday(day));
    const options = [
      day <= today && ['done', 'HA done'],
      day >= today && ['planned', 'Plan HA'],
      ['away', 'Away or not available'],
      (usual || kind === 'cancelled') && ['cancelled', usual ? 'Unit HA cancelled' : 'No HA'],
      ['', usual ? (day < today ? 'Not marked' : 'Unit HA as usual') : 'Nothing planned'],
    ].filter(Boolean);
    $('day-title').textContent = full(day);
    $('day-info').textContent = result.days.includes(day) ? 'Suggested day for HA.'
      : day < today ? 'Only days marked “HA done” count.' : 'What’s happening on this day?';
    $('day-options').innerHTML = options.map(([k, label]) =>
      `<button data-choose="${k}" aria-pressed="${k === (kind === 'unit' || (day < today && kind === 'planned') ? '' : kind)}">${label}</button>`).join('');
  }

  // ---------- Events ----------
  function resetForm() {
    editing = null;
    $('away-form').reset();
    $('away-to').min = '';
    $('away-error').hidden = true;
    $('away-save').textContent = 'Add days away';
    $('away-cancel').hidden = true;
  }

  function closeDay() {
    const day = openDay;
    openDay = null;
    $('day').close();
    $('grid').querySelector(`[data-open="${day}"]`)?.focus();
  }

  function moveMonth(step) {
    const d = new Date(Date.UTC(month.y, month.m + step, 1));
    month = { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    render();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { set, day, open, choose, weekday: wd, edit, delete: del } = b.dataset;
    if (set) setDay(Number(day), set);
    else if (open) { openDay = Number(open); renderDay(openDay); $('day').showModal(); }
    else if (choose !== undefined) { setDay(openDay, choose); closeDay(); }
    else if (wd) commit(s => {
      const n = Number(wd);
      s.weekdays = s.weekdays.includes(n) ? s.weekdays.filter(x => x !== n) : [...s.weekdays, n];
    });
    else if (edit) {
      editing = Number(edit);
      const a = state.away[editing];
      $('away-from').value = a.from; $('away-to').value = a.to; $('away-label').value = a.label;
      $('away-error').hidden = true;
      $('away-save').textContent = 'Save changes';
      $('away-cancel').hidden = false;
      $('away-from').focus();
    } else if (del) { resetForm(); commit(s => s.away.splice(Number(del), 1)); }
    else if (b.id === 'accept') { const days = result.days.map(toISO); commit(s => s.planned.push(...days)); }
  });

  $('day-close').onclick = closeDay;
  $('day').addEventListener('close', () => { openDay = null; });
  $('day').addEventListener('click', e => { if (e.target === $('day')) closeDay(); });
  $('prev').onclick = () => moveMonth(-1);
  $('next').onclick = () => moveMonth(1);
  $('today').onclick = () => { month = { y: parts(today).y, m: parts(today).m }; render(); };
  $('undo').onclick = () => {
    if (!undoStack.length) return;
    state = JSON.parse(undoStack.pop());
    resetForm(); save(); render();
  };
  $('example').onclick = () => { resetForm(); commit(s => Object.assign(s, exampleState())); };
  $('reset').onclick = () => { resetForm(); commit(s => Object.assign(s, empty())); };
  $('away-cancel').onclick = resetForm;
  $('away-from').onchange = () => {
    $('away-to').min = $('away-from').value;
    if (!$('away-to').value) $('away-to').value = $('away-from').value;
  };
  $('away-form').addEventListener('submit', e => {
    e.preventDefault();
    const a = { from: $('away-from').value, to: $('away-to').value, label: $('away-label').value };
    const error = !HA.isISO(a.from) || !HA.isISO(a.to) ? 'Enter both dates.'
      : a.to < a.from ? 'The last day must be on or after the first day.'
      : toDay(a.to) > today + 365 ? 'Choose dates within the next year.' : '';
    $('away-error').textContent = error;
    $('away-error').hidden = !error;
    if (error) return;
    const index = editing;
    resetForm();
    commit(s => { if (index === null) s.away.push(a); else s.away[index] = a; });
  });

  // Move on to the new day if the page is left open past midnight.
  document.addEventListener('visibilitychange', () => {
    const now = HA.localToday();
    if (!document.hidden && now !== today) { today = now; render(); }
  });

  // On the hosted copy, keep what is on screen when a new version reloads the page.
  const hot = window.claude?.hot;
  const start = kept => {
    if (kept?.state) {
      state = clean(kept.state);
      month = kept.month;
      ['from', 'to', 'label'].forEach(k => { if (kept.form?.[k]) $(`away-${k}`).value = kept.form[k]; });
    }
    save();
    render();
  };
  hot?.snapshot?.(() => ({ state, month,
    form: { from: $('away-from').value, to: $('away-to').value, label: $('away-label').value } }));
  if (hot?.ready) hot.ready(start); else start(hot?.data);
}
