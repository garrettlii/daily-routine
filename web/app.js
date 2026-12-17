(function () {
  const api = window.API;
  const { toMin, blockMinutes } = api.helpers;
  const RESET_HOUR = (window.APP_CONFIG && window.APP_CONFIG.resetHour) ?? 4;
  const $app = document.getElementById('app');
  const $tabs = document.getElementById('tabs');
  const $sheet = document.getElementById('sheet');

  const S = {
    day: null, nowMin: 0, blocks: [], logs: [], acts: [], actById: {}, errands: [],
    view: 'today', reviewDay: null, picks: {}, loadedAt: 0, error: null,
  };

  // ───────────── Time and formatting ─────────────
  const pad = (n) => String(n).padStart(2, '0');
  const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return localDate(d); };
  function logicalNow() {
    const now = new Date();
    const day = localDate(new Date(now.getTime() - RESET_HOUR * 3600e3));
    const nowMin = Math.floor((now - parseDay(day)) / 60000);
    return { day, nowMin, now };
  }
  const clock = (t) => { const m = toMin(t); let h = Math.floor(m / 60) % 12; if (h === 0) h = 12; return m % 60 ? `${h}:${pad(m % 60)}` : `${h}`; };
  const clockFull = (t) => { const m = toMin(t); let h = Math.floor(m / 60) % 12; if (h === 0) h = 12; return `${h}:${pad(m % 60)}`; };
  const timeLabel = (b) => (b.end_time ? `${clock(b.start_time)}–${clock(b.end_time)}` : `~${clockFull(b.start_time)}`);
  const dur = (m) => { m = Math.round(m); const h = Math.floor(m / 60); return h ? `${h}h ${pad(m % 60)}m` : `${m}m`; };
  const nowText = (min) => { const m = min % 1440; let h = Math.floor(m / 60) % 12; if (h === 0) h = 12; return `${h}:${pad(m % 60)} ${m >= 720 ? 'pm' : 'am'}`; };
  const longDate = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const shortDay = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: 'short' });
  const rowDay = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const actLabel = (id) => (S.actById[id] ? S.actById[id].label : id);
  const actColor = (id) => (S.actById[id] ? S.actById[id].color : '#5B6170');

  const isChecked = (b) => b.status === 'done' || b.status === 'auto';
  const currentBlock = () => S.blocks.find((b) => b.end_time && toMin(b.start_time) <= S.nowMin && S.nowMin < toMin(b.end_time));
  const nextBlock = () => S.blocks.find((b) => toMin(b.start_time) > S.nowMin && b.status === 'pending');
  const logsFor = (id) => S.logs.filter((l) => l.day_block_id === id);
  const openErrands = () => S.errands.filter((e) => !e.done_at);

  // ───────────── Data ─────────────
  async function loadToday() {
    const t = logicalNow();
    S.day = t.day; S.nowMin = t.nowMin;
    const [acts, blocks, errands] = await Promise.all([
      S.acts.length ? S.acts : api.activities(),
      api.ensureToday(t.day, t.nowMin),
      api.errands(t.day),
    ]);
    S.acts = acts; S.actById = Object.fromEntries(acts.map((a) => [a.id, a]));
    S.blocks = blocks; S.errands = errands;
    S.logs = await api.logsRange(t.day, t.day);
    S.loadedAt = Date.now();
    if (!S.reviewDay) S.reviewDay = t.day;
  }

  async function act(fn, msg) {
    try { await fn(); await loadToday(); render(); if (msg) toast(msg); }
    catch (e) { toast(e.message || 'Something went wrong. Try again.'); }
  }

  let toastTimer;
  function toast(text) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  // ───────────── Pieces ─────────────
  const tick = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><polyline points="2.5,7.5 5.5,10.5 11.5,3.5" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>';
  const pillText = { fixed: 'Fixed', flex: 'Flexible', choice: 'Choice', signal: 'Signal' };

  function ring(done, total) {
    const c = 2 * Math.PI * 25, f = total ? done / total : 0;
    return `<div class="ring"><svg width="60" height="60" viewBox="0 0 60 60" role="img" aria-label="${done} of ${total} blocks done">
      <circle cx="30" cy="30" r="25" fill="none" stroke="var(--line-strong)" stroke-width="6"></circle>
      <circle cx="30" cy="30" r="25" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 30 30)"></circle>
      </svg><span>${done}/${total}</span></div>`;
  }

  function subText(b, isNow) {
    if (b.status === 'auto') return 'Auto-checked';
    if (b.status === 'missed') return 'Missed';
    if (b.status === 'skipped') return 'Skipped';
    if (b.status === 'done') {
      const ls = logsFor(b.id);
      if (b.kind === 'choice' && ls.length) return 'Logged: ' + ls.map((l) => `${actLabel(l.activity_id)} ${dur(l.minutes)}`).join(', ');
      return b.progress_note || b.block_note || '';
    }
    if (isNow) return 'Happening now';
    return b.block_note || '';
  }

  function blockRow(b, cur) {
    const isNow = cur && cur.id === b.id;
    const checked = isChecked(b);
    const cls = ['row', isNow ? 'is-now' : '', checked ? 'is-done' : '', b.status === 'missed' ? 'is-missed' : '', b.status === 'skipped' ? 'is-skipped' : ''].join(' ');
    const sub = subText(b, isNow);
    const label = checked ? `Uncheck ${b.title}` : b.kind === 'choice' ? `Log ${b.title}` : `Check off ${b.title}`;
    return `<div class="${cls}">
      <span class="time">${timeLabel(b)}</span>
      <button class="body" data-open="${b.id}" style="border:0;background:transparent;text-align:left;padding:6px 0;min-height:44px" aria-label="Details for ${esc(b.title)}">
        <span class="title">${esc(b.title)}</span>
        <span class="meta"><span class="pill ${b.kind}">${pillText[b.kind]}</span>${sub ? `<span>${esc(sub)}</span>` : ''}</span>
      </button>
      <button class="check ${b.status === 'auto' ? 'auto' : ''} ${b.status === 'skipped' ? 'skipped' : ''}" data-check="${b.id}" aria-pressed="${checked}" aria-label="${esc(label)}"><span>${tick}</span></button>
    </div>`;
  }

  function nowCard() {
    const cur = currentBlock();
    const nxt = nextBlock();
    const nextLine = nxt ? `<span class="sub">Next: ${esc(nxt.title)}, ${nxt.end_time ? 'at ' + clockFull(nxt.start_time) : 'around ' + clockFull(nxt.start_time)} · ${pillText[nxt.kind].toLowerCase()}</span>` : '<span class="sub">Nothing else scheduled today.</span>';
    if (!cur) {
      return `<section class="now" aria-label="Now">
        <div class="now-top"><span class="when">${nowText(S.nowMin)}</span></div>
        <h2>${nxt ? 'Free until ' + clockFull(nxt.start_time) : 'Done for today'}</h2>
        ${nextLine}
      </section>`;
    }
    const left = toMin(cur.end_time) - S.nowMin;
    const pick = S.picks[cur.id] || cur.default_option || cur.options[0];
    const chips = cur.kind === 'choice' && cur.status === 'pending'
      ? `<div style="display:flex;flex-direction:column;gap:8px"><span class="sub">Doing right now</span><div class="chips">${cur.options.map((o) =>
          `<button class="chip" data-pick="${cur.id}:${o}" aria-pressed="${o === pick}">${esc(actLabel(o))}</button>`).join('')}</div></div>` : '';
    const errand = openErrands()[0];
    const nudge = errand && (cur.kind === 'choice' || cur.kind === 'signal') && cur.status === 'pending'
      ? `<hr><div class="nudge"><div><span class="sub">Errand that fits here</span><strong>${esc(errand.title)}</strong></div>
         <button class="btn-ghost-dark" data-errand="${errand.id}" data-done="true">Done</button></div>` : '';
    let action;
    if (cur.status === 'pending') {
      action = cur.kind === 'choice'
        ? `<button class="btn-primary-inv" data-open="${cur.id}">Finish and log this block</button>`
        : `<button class="btn-primary-inv" data-check="${cur.id}" aria-pressed="false">Check off ${esc(cur.title)}</button>`;
    } else {
      action = `<span class="sub">${esc(subText(cur, false) || (cur.status === 'skipped' ? 'Skipped' : 'Checked off'))}</span>`;
    }
    return `<section class="now" aria-label="Now">
      <div class="now-top"><span class="when">Now · ${timeLabel(cur)}</span><span>${dur(left)} left</span></div>
      <h2>${esc(cur.title)}</h2>
      ${chips}${nudge}
      ${action}
      ${nextLine}
    </section>`;
  }

  function errandsCard() {
    const rows = S.errands.map((e) => {
      const done = !!e.done_at;
      const age = Math.floor((Date.now() - new Date(e.created_at)) / 864e5);
      return `<div class="row ${done ? 'is-done' : ''}" style="padding-left:8px">
        <div class="body"><span class="title">${esc(e.title)}</span><span class="meta">${done ? 'Done today' : age < 1 ? 'Added today' : `Added ${age} day${age > 1 ? 's' : ''} ago`}</span></div>
        <button class="check" data-errand="${e.id}" data-done="${!done}" aria-pressed="${done}" aria-label="${done ? 'Uncheck' : 'Check off'} ${esc(e.title)}"><span>${tick}</span></button>
      </div>`;
    }).join('');
    return `<section class="card" aria-label="Errands">
      <div class="card-head"><h2>Errands</h2><small>Carry over until done</small></div>
      ${rows || '<p class="empty">No errands. Add one when something comes up.</p>'}
      <form class="add-errand" id="add-errand"><label for="errand-title" class="visually-hidden" style="position:absolute;left:-9999px">New errand</label>
        <input id="errand-title" placeholder="Add an errand" autocomplete="off" enterkeyhint="done"><button class="btn" type="submit">Add</button></form>
    </section>`;
  }

  // ───────────── Views ─────────────
  function viewToday() {
    const cur = currentBlock();
    const done = S.blocks.filter(isChecked).length;
    return `
      <header class="head"><div class="head-text"><span class="date">${longDate(S.day)} · ${nowText(S.nowMin)}</span><h1>Today</h1></div>${ring(done, S.blocks.length)}</header>
      ${api.mode === 'demo' ? '<p class="banner">Demo mode: sample data saved in this browser. Add your Supabase keys to config.js to sync with the widget.</p>' : ''}
      ${nowCard()}
      <section class="card" aria-label="Routine">
        <div class="card-head"><h2>Routine</h2><small>Resets at ${RESET_HOUR} am</small></div>
        ${S.blocks.map((b) => blockRow(b, cur)).join('') || '<p class="empty">No blocks today. Add rows to routine_blocks in Supabase.</p>'}
      </section>
      ${errandsCard()}
      ${api.mode === 'live' ? '<button class="link-btn" data-signout>Sign out</button>' : '<button class="link-btn" data-resetdemo>Reset demo data</button>'}`;
  }

  async function viewReview() {
    const day = S.reviewDay;
    const [blocks, logs, errandsDone, ending] = await Promise.all([
      api.blocksRange(day, day), api.logsRange(day, day), api.errandsDoneOn(day), api.endingSoon(S.day),
    ]);
    const byAct = {};
    logs.forEach((l) => { byAct[l.activity_id] = (byAct[l.activity_id] || 0) + l.minutes; });
    const signal = S.acts.find((a) => a.is_signal);
    const sigMin = signal ? byAct[signal.id] || 0 : 0;
    const max = Math.max(1, ...Object.values(byAct));
    const checked = blocks.filter(isChecked).length;
    const missed = blocks.filter((b) => b.status === 'missed');
    const skipped = blocks.filter((b) => b.status === 'skipped');
    const notes = blocks.filter((b) => b.progress_note).map((b) => {
      const ls = logs.filter((l) => l.day_block_id === b.id).sort((x, y) => y.minutes - x.minutes);
      const a = ls[0] ? ls[0].activity_id : b.activity_id;
      return `<div class="note-item"><b style="color:${actColor(a)}">${esc(a ? actLabel(a) : b.title)}</b><span>${esc(b.progress_note)}</span></div>`;
    }).join('');
    const isToday = day === S.day;
    // Blocks ending soon, minus ones that simply continue under the same title the next day.
    const heads = ending.filter((r) => r.active_until && r.active_until >= S.day
        && !ending.some((o) => o.title === r.title && o.active_from === addDays(r.active_until, 1))).map((r) => {
      const n = Math.round((parseDay(r.active_until) - parseDay(S.day)) / 864e5);
      if (n > 14) return '';
      const next = ending.find((o) => o.active_from === addDays(r.active_until, 1) && o.start_time && r.start_time && toMin(o.start_time) === toMin(r.start_time));
      const then = next ? ` From ${parseDay(next.active_from).toLocaleDateString(undefined, { weekday: 'long' })}, its ${clockFull(r.start_time)} slot becomes ${esc(next.title)}.` : '';
      return `<section class="heads-up"><b>${n === 0 ? 'Last day today' : `Ends in ${n} day${n > 1 ? 's' : ''}`}</b><span>${esc(r.title)} runs through ${longDate(r.active_until)}.${then}</span></section>`;
    }).join('');
    const bars = S.acts.filter((a) => byAct[a.id]).map((a) => `<div class="stat">
        <div class="stat-line"><span style="font-weight:500">${esc(a.label)}</span><span class="num">${dur(byAct[a.id])}</span></div>
        <div class="bar"><div style="width:${(byAct[a.id] / max * 100).toFixed(0)}%;background:${a.color}"></div></div></div>`).join('');
    return `
      <header class="head"><div class="head-text"><span class="date">${longDate(day)}</span><h1>${isToday ? 'Day review' : 'Review'}</h1></div>
        <div class="day-nav"><button data-review="-1" aria-label="Previous day">‹</button><button data-review="1" aria-label="Next day" ${isToday ? 'disabled' : ''}>›</button></div></header>
      ${signal ? `<section class="signal-card" aria-label="Signal goal"><span class="label">Signal: ${esc(signal.label)}</span>
        <div class="big"><b>${dur(sigMin)}</b>${signal.daily_target_min ? `<span>of ${dur(signal.daily_target_min)} target</span>` : ''}</div>
        ${signal.daily_target_min ? `<div class="bar"><div style="width:${Math.min(100, sigMin / signal.daily_target_min * 100).toFixed(0)}%"></div></div>` : ''}</section>` : ''}
      <section class="card"><div class="card-head"><h2>Hours by priority</h2></div>${bars || '<p class="empty">No hours logged yet. Check off blocks to log time.</p>'}</section>
      <section class="card"><div class="card-head"><h2>Blocks</h2><small>${checked} / ${blocks.length} done</small></div>
        ${missed.map((b) => `<div class="list-line"><span class="pill">Missed</span><span>${esc(b.title)}</span></div>`).join('')}
        ${skipped.map((b) => `<div class="list-line"><span class="pill">Skipped</span><span>${esc(b.title)}</span></div>`).join('')}
        ${!missed.length && !skipped.length ? `<p class="empty">${isToday ? 'Nothing missed so far.' : 'Nothing missed.'}</p>` : ''}
        <div class="card-head" style="padding-top:8px"><h2>Errands done</h2></div>
        ${errandsDone.map((e) => `<div class="list-line">${esc(e.title)}</div>`).join('') || '<p class="empty">None.</p>'}</section>
      ${notes ? `<section class="card"><div class="card-head"><h2>Progress notes</h2></div>${notes}</section>` : ''}
      ${isToday ? heads : ''}`;
  }

  async function viewHistory() {
    const from = addDays(S.day, -6);
    const [logs, blocks] = await Promise.all([api.logsRange(from, S.day), api.blocksRange(from, S.day)]);
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const per = Object.fromEntries(days.map((d) => [d, {}]));
    logs.forEach((l) => { if (per[l.day]) per[l.day][l.activity_id] = (per[l.day][l.activity_id] || 0) + l.minutes; });
    const totals = days.map((d) => Object.values(per[d]).reduce((a, b) => a + b, 0));
    const max = Math.max(60, ...totals);
    const H = 150;
    const cols = days.map((d, i) => `<div class="col"><small>${(totals[i] / 60).toFixed(1)}</small><div class="stack">${
      S.acts.filter((a) => per[d][a.id]).map((a) => `<div style="height:${Math.round(per[d][a.id] / max * H)}px;background:${a.color}"></div>`).join('')}</div></div>`).join('');
    const week = {};
    logs.forEach((l) => { week[l.activity_id] = (week[l.activity_id] || 0) + l.minutes; });
    const rows = days.slice().reverse().map((d) => {
      const bs = blocks.filter((b) => b.day === d);
      const t = Object.values(per[d]).reduce((a, b) => a + b, 0);
      return `<button class="day-row" data-goreview="${d}"><b>${rowDay(d)}</b><span class="num">${dur(t)}</span><span class="muted">${bs.filter(isChecked).length}/${bs.length} blocks</span>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><polyline points="6,3 11,8 6,13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></polyline></svg></button>`;
    }).join('');
    return `
      <header class="head"><div class="head-text"><span class="date">${parseDay(from).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to ${parseDay(S.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><h1>History</h1></div></header>
      <section class="card"><div class="card-head"><h2>Hours per day</h2></div>
        <div class="chart" role="img" aria-label="Hours per day by priority for the last 7 days">${cols}</div>
        <div class="chart-labels">${days.map((d) => `<span class="${d === S.day ? 'today' : ''}">${shortDay(d)}</span>`).join('')}</div>
        <div class="legend">${S.acts.map((a) => `<span><i style="background:${a.color}"></i>${esc(a.label)}</span>`).join('')}</div></section>
      <section class="card"><div class="card-head"><h2>This week</h2></div>
        ${S.acts.filter((a) => week[a.id]).map((a) => `<div class="stat-line" style="padding:6px 6px 6px 0"><span><i class="swatch" style="background:${a.color}"></i> ${esc(a.label)}</span><span class="num">${dur(week[a.id])}</span></div>`).join('') || '<p class="empty">No hours logged this week.</p>'}</section>
      <section class="card" style="padding-top:8px">${rows}</section>`;
  }

  function viewSignIn(err) {
    return `<header class="head"><div class="head-text"><span class="date">Daily routine</span><h1>Sign in</h1></div></header>
      <form class="signin" id="signin">
        ${err ? `<p class="banner error">${esc(err)}</p>` : ''}
        <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required></div>
        <button class="btn" type="submit" style="min-height:52px">Sign in</button>
        <p class="empty" style="padding:0">Use the user you created in Supabase → Authentication.</p>
      </form>`;
  }

  // ───────────── Log sheet ─────────────
  function openSheet(id) {
    const b = S.blocks.find((x) => x.id === id);
    if (!b) return;
    const mins = blockMinutes(b);
    const existing = logsFor(b.id);
    const split = {};
    if (b.kind === 'choice') {
      b.options.forEach((o) => { split[o] = 0; });
      if (existing.length) existing.forEach((l) => { split[l.activity_id] = l.minutes; });
      else split[S.picks[b.id] || b.default_option || b.options[0]] = mins;
    }
    const errands = openErrands();
    const draw = () => {
      const total = Object.values(split).reduce((a, c) => a + c, 0);
      const off = b.kind === 'choice' && total !== mins;
      $sheet.innerHTML = `<form method="dialog" class="sheet-body" id="sheet-form">
        <div class="grabber" aria-hidden="true"></div>
        <div style="display:flex;flex-direction:column;gap:4px">
          <h2 id="sheet-title">${b.kind === 'choice' ? 'What did you do?' : esc(b.title)}</h2>
          <span class="date">${b.kind === 'choice' ? esc(b.title) + ' · ' : ''}${timeLabel(b)}${mins ? ' · ' + dur(mins) : ''}</span>
        </div>
        ${b.kind === 'choice' ? `<div>${b.options.map((o) => `<div class="split-row"><span class="dot" style="background:${actColor(o)}" aria-hidden="true"></span>
            <span class="name">${esc(actLabel(o))}</span>
            <button type="button" data-step="${o}:-15" aria-label="Remove 15 minutes of ${esc(actLabel(o))}">−</button>
            <output>${split[o]}m</output>
            <button type="button" data-step="${o}:15" aria-label="Add 15 minutes of ${esc(actLabel(o))}">+</button></div>`).join('')}
          <div class="total"><span>Logged</span><output class="${off ? 'off' : ''}">${total} of ${mins} min${off ? (total > mins ? ', over' : `, ${mins - total}m unaccounted`) : ''}</output></div></div>` : ''}
        <div class="field"><label for="note">Progress note <span>(optional)</span></label>
          <textarea id="note" rows="2" placeholder="${b.kind === 'choice' || b.kind === 'signal' ? 'e.g. Finished Week 3 videos' : 'Anything worth remembering'}">${esc(b.progress_note || '')}</textarea></div>
        ${errands.map((e) => `<label class="checkline"><input type="checkbox" data-also="${e.id}"><span>Also finished: ${esc(e.title)}</span></label>`).join('')}
        <div class="sheet-actions">
          <button class="btn" type="button" data-save>${b.kind === 'choice' ? `Log ${dur(total)}` : isChecked(b) ? 'Save note' : 'Check off'}</button>
          ${b.status === 'pending' ? '<button class="btn secondary" type="button" data-skip>I skipped this block</button>'
            : '<button class="btn secondary" type="button" data-uncheck>Mark as not done</button>'}
          <button class="btn secondary" type="button" data-close>Cancel</button>
        </div></form>`;
    };
    draw();
    $sheet.onclick = async (ev) => {
      const t = ev.target.closest('button');
      if (ev.target === $sheet) { $sheet.close(); return; }
      if (!t) return;
      const note = () => $sheet.querySelector('#note').value;
      const also = () => [...$sheet.querySelectorAll('[data-also]:checked')].map((i) => i.dataset.also);
      if (t.dataset.step) {
        const [o, d] = t.dataset.step.split(':');
        split[o] = Math.max(0, Math.min(mins, split[o] + Number(d)));
        const keepNote = note(); const keepAlso = also();
        draw();
        $sheet.querySelector('#note').value = keepNote;
        keepAlso.forEach((id) => { const el = $sheet.querySelector(`[data-also="${id}"]`); if (el) el.checked = true; });
      } else if (t.hasAttribute('data-close')) {
        $sheet.close();
      } else if (t.hasAttribute('data-save')) {
        const n = note(); const extra = also();
        $sheet.close();
        await act(async () => {
          await api.complete(b.id, b.kind === 'choice' ? split : null, n);
          for (const id of extra) await api.setErrand(id, true, S.day);
        }, b.kind === 'choice' ? `Logged ${dur(Object.values(split).reduce((a, c) => a + c, 0))}` : 'Checked off');
      } else if (t.hasAttribute('data-skip')) {
        $sheet.close(); await act(() => api.reset(b.id, 'skipped'), 'Marked skipped');
      } else if (t.hasAttribute('data-uncheck')) {
        $sheet.close(); await act(() => api.reset(b.id, 'pending'), 'Unchecked');
      }
    };
    if (!$sheet.open) $sheet.showModal();
  }

  // ───────────── Render + events ─────────────
  let renderSeq = 0;
  async function render() {
    const seq = ++renderSeq;
    document.querySelectorAll('[data-tab]').forEach((a) => { if (a.dataset.tab === S.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.title = { today: 'Today', review: 'Review', history: 'History' }[S.view];
    let html;
    try {
      html = S.view === 'review' ? await viewReview() : S.view === 'history' ? await viewHistory() : viewToday();
    } catch (e) {
      html = `<p class="banner error">Couldn’t load: ${esc(e.message)}. Check your connection and reopen the app.</p>`;
    }
    if (seq === renderSeq) $app.innerHTML = html;
  }

  $app.addEventListener('click', async (ev) => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.check) {
      const b = S.blocks.find((x) => x.id === t.dataset.check);
      if (!b) return;
      if (isChecked(b) || b.status === 'skipped') await act(() => api.reset(b.id, 'pending'), 'Unchecked');
      else if (b.kind === 'choice') openSheet(b.id);
      else await act(() => api.complete(b.id, null, null), `Checked off ${b.title}`);
    } else if (t.dataset.open) {
      openSheet(t.dataset.open);
    } else if (t.dataset.pick) {
      const [id, o] = t.dataset.pick.split(':'); S.picks[id] = o; render();
    } else if (t.dataset.errand) {
      await act(() => api.setErrand(t.dataset.errand, t.dataset.done === 'true', S.day), t.dataset.done === 'true' ? 'Errand done' : 'Errand reopened');
    } else if (t.dataset.review) {
      S.reviewDay = addDays(S.reviewDay, Number(t.dataset.review)); render();
    } else if (t.dataset.goreview) {
      S.reviewDay = t.dataset.goreview; location.hash = 'review';
    } else if (t.hasAttribute('data-signout')) {
      await api.signOut(); location.reload();
    } else if (t.hasAttribute('data-resetdemo')) {
      api.resetDemo(); location.reload();
    }
  });

  $app.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (ev.target.id === 'add-errand') {
      const input = ev.target.querySelector('input');
      const title = input.value.trim();
      if (title) await act(() => api.addErrand(title), 'Errand added');
    } else if (ev.target.id === 'signin') {
      const email = ev.target.querySelector('#email').value, pw = ev.target.querySelector('#password').value;
      try { await api.signIn(email, pw); await start(); }
      catch (e) { $app.innerHTML = viewSignIn('Sign-in failed: ' + e.message); }
    }
  });

  function route() {
    const h = location.hash.replace('#', '') || 'today';
    if (h === 'log') {
      S.view = 'today'; history.replaceState(null, '', '#today');
      render().then(() => { const c = currentBlock(); if (c) openSheet(c.id); });
      return;
    }
    S.view = ['today', 'review', 'history'].includes(h) ? h : 'today';
    if (S.view === 'review' && !S.reviewDay) S.reviewDay = S.day;
    render();
  }

  async function refresh() {
    const t = logicalNow();
    const stale = t.day !== S.day || Date.now() - S.loadedAt > 5 * 60e3;
    if (stale) { try { await loadToday(); } catch (e) { /* keep last data */ } }
    else S.nowMin = t.nowMin;
    if (!$sheet.open && S.view === 'today') render();
  }

  async function start() {
    const session = await api.session();
    if (!session) { $tabs.hidden = true; $app.innerHTML = viewSignIn(); return; }
    $tabs.hidden = false;
    try { await loadToday(); }
    catch (e) { $app.innerHTML = `<p class="banner error">Couldn’t reach Supabase: ${esc(e.message)}</p>`; return; }
    route();
  }

  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(refresh, 60e3);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  start();
})();
