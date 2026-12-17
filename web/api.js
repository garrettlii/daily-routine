// Data layer. Talks to Supabase when config.js is filled in; otherwise runs a
// demo backend in this browser with the same behavior as supabase/schema.sql.
(function () {
  const cfg = window.APP_CONFIG || {};
  const isConfigured = /^https:\/\//.test(cfg.supabaseUrl || '') && !/YOUR-/.test(cfg.supabaseAnonKey || 'YOUR-');

  const toMin = (t) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const blockMinutes = (b) => (b.end_time ? Math.max(0, toMin(b.end_time) - toMin(b.start_time)) : 0);
  const sortBlocks = (a, b) => toMin(a.start_time) - toMin(b.start_time) || a.sort - b.sort;

  // ───────────── Live: Supabase ─────────────
  function liveApi() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      mode: 'live',
      async session() { return must(await sb.auth.getSession()).session; },
      async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async activities() { return must(await sb.from('activities').select('*').order('sort')); },
      async ensureToday(day, nowMin) { return must(await sb.rpc('ensure_today', { p_day: day, p_now_min: nowMin })); },
      async complete(id, logs, note) { return must(await sb.rpc('complete_block', { p_id: id, p_logs: logs || null, p_note: note || null })); },
      async reset(id, status) { return must(await sb.rpc('reset_block', { p_id: id, p_status: status || 'pending' })); },
      async blocksRange(from, to) {
        return must(await sb.from('day_blocks').select('*').gte('day', from).lte('day', to).order('day').order('start_time'));
      },
      async logsRange(from, to) {
        return must(await sb.from('time_logs').select('day, activity_id, minutes, day_block_id').gte('day', from).lte('day', to));
      },
      async endingSoon(day) {
        return must(await sb.from('routine_blocks').select('title, start_time, active_from, active_until'));
      },
      async errands(day) {
        return must(await sb.from('errands').select('*').or(`done_at.is.null,done_day.eq.${day}`).order('created_at'));
      },
      async errandsDoneOn(day) { return must(await sb.from('errands').select('*').eq('done_day', day)); },
      async addErrand(title) { return must(await sb.from('errands').insert({ title }).select().single()); },
      async setErrand(id, done, day) {
        const patch = done ? { done_at: new Date().toISOString(), done_day: day } : { done_at: null, done_day: null };
        return must(await sb.from('errands').update(patch).eq('id', id).select().single());
      },
    };
  }

  // ───────────── Demo: this browser only ─────────────
  function demoApi() {
    const KEY = 'daily-routine-demo-v1';
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    const activities = [
      { id: 'nn', label: 'Neural networks', color: '#2348C9', daily_target_min: 300, is_signal: true, sort: 1 },
      { id: 'bluedot', label: 'BlueDot', color: '#0F766E', daily_target_min: null, is_signal: false, sort: 2 },
      { id: 'piano', label: 'Piano', color: '#B4540A', daily_target_min: 30, is_signal: false, sort: 3 },
      { id: 'la', label: 'Linear algebra', color: '#6D3FD1', daily_target_min: null, is_signal: false, sort: 4 },
    ];
    const R = (title, start, end, kind, activity, options, def, note, from, until, sort) => ({
      id: uid(), title, start_time: start, end_time: end, kind, activity_id: activity, options: options || [],
      default_option: def, note, active_from: from, active_until: until, sort,
    });
    const routine = () => [
      R('Wake up', '10:00', null, 'flex', null, [], null, null, null, null, 1),
      R('Breakfast', '10:30', '11:00', 'flex', null, [], null, null, null, null, 2),
      R('Work block', '11:15', '11:50', 'choice', null, ['nn', 'piano', 'la'], 'nn', null, null, null, 3),
      R('BlueDot Technical Course', '12:00', '14:00', 'fixed', 'bluedot', [], null, null, null, '2026-12-19', 4),
      R('Neural networks', '12:00', '14:00', 'signal', 'nn', [], null, 'Replaces BlueDot', '2026-12-20', null, 4),
      R('Work block', '14:30', '15:45', 'choice', null, ['nn', 'piano', 'bluedot', 'la'], 'nn', null, null, '2026-12-19', 5),
      R('Work block', '14:30', '15:45', 'choice', null, ['nn', 'piano', 'la'], 'nn', null, '2026-12-20', null, 5),
      R('Eat banana', '15:50', null, 'flex', null, [], null, null, null, null, 6),
      R('Gym', '16:00', '17:30', 'fixed', null, [], null, null, null, null, 7),
      R('Creatine + protein shake', '18:00', null, 'flex', null, [], null, null, null, null, 8),
      R('Piano', '18:00', '18:30', 'flex', 'piano', [], null, 'Merry-Go-Round of Life', null, null, 9),
      R('Dinner', '18:30', null, 'flex', null, [], null, null, null, null, 10),
      R('Study neural networks', '19:00', '23:00', 'signal', 'nn', [], null, null, null, null, 11),
    ];
    let db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* private mode */ } };
    if (!db) {
      db = { routine: routine(), days: [], logs: [], errands: [
        { id: uid(), title: 'Buy Secret Santa gift for Abe', created_at: new Date(Date.now() - 2 * 864e5).toISOString(), done_at: null, done_day: null },
        { id: uid(), title: 'Email professors about absences', created_at: new Date().toISOString(), done_at: null, done_day: null },
      ], seededHistory: false };
    }

    const logDefault = (b) => {
      const act = b.kind === 'choice' ? b.default_option : b.activity_id;
      const m = blockMinutes(b);
      if (act && m > 0) db.logs.push({ id: uid(), day_block_id: b.id, day: b.day, activity_id: act, minutes: m });
    };
    const materialize = (day) => {
      for (const rb of db.routine) {
        if (rb.active_from && rb.active_from > day) continue;
        if (rb.active_until && rb.active_until < day) continue;
        if (db.days.some((d) => d.day === day && d.block_id === rb.id)) continue;
        db.days.push({ id: uid(), day, block_id: rb.id, title: rb.title, start_time: rb.start_time, end_time: rb.end_time,
          kind: rb.kind, activity_id: rb.activity_id, options: rb.options, default_option: rb.default_option,
          block_note: rb.note, sort: rb.sort, status: 'pending', completed_at: null, progress_note: null });
      }
    };
    // Sample history so Review and History have something to show in demo mode.
    const seedHistory = (today) => {
      if (db.seededHistory) return;
      const base = new Date(today + 'T12:00:00');
      for (let i = 6; i >= 1; i--) {
        const d = new Date(base); d.setDate(d.getDate() - i);
        const day = d.toISOString().slice(0, 10);
        materialize(day);
        db.days.filter((b) => b.day === day).forEach((b, j) => {
          const skip = (i + j) % 5 === 0 && b.kind !== 'fixed';
          b.status = skip ? 'missed' : b.kind === 'fixed' ? 'auto' : 'done';
          if (!skip) {
            if (b.kind === 'choice' && i % 2 === 0 && blockMinutes(b) >= 60) {
              db.logs.push({ id: uid(), day_block_id: b.id, day, activity_id: 'nn', minutes: blockMinutes(b) - 30 });
              db.logs.push({ id: uid(), day_block_id: b.id, day, activity_id: 'piano', minutes: 30 });
            } else logDefault(b);
          }
        });
      }
      db.seededHistory = true;
    };

    const delay = (v) => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(v))), 60));
    return {
      mode: 'demo',
      async session() { return { demo: true }; },
      async signIn() {}, async signOut() {},
      async activities() { return delay(activities); },
      async ensureToday(day, nowMin) {
        seedHistory(day);
        materialize(day);
        for (const b of db.days) {
          if (b.status !== 'pending') continue;
          if (b.day < day && b.kind !== 'fixed') b.status = 'missed';
          else if (b.kind === 'fixed' && (b.day < day || (b.day === day && toMin(b.end_time || b.start_time) <= nowMin))) {
            b.status = 'auto'; b.completed_at = new Date().toISOString(); logDefault(b);
          }
        }
        save();
        return delay(db.days.filter((b) => b.day === day).sort(sortBlocks));
      },
      async complete(id, logs, note) {
        const b = db.days.find((x) => x.id === id); if (!b) throw new Error('Block not found');
        b.status = 'done'; b.completed_at = new Date().toISOString();
        if (note && note.trim()) b.progress_note = note.trim();
        db.logs = db.logs.filter((l) => l.day_block_id !== id);
        if (!logs) logDefault(b);
        else Object.entries(logs).forEach(([a, m]) => { if (m > 0) db.logs.push({ id: uid(), day_block_id: id, day: b.day, activity_id: a, minutes: m }); });
        save(); return delay(b);
      },
      async reset(id, status) {
        const b = db.days.find((x) => x.id === id); if (!b) throw new Error('Block not found');
        db.logs = db.logs.filter((l) => l.day_block_id !== id);
        b.status = status || 'pending'; b.completed_at = null; save(); return delay(b);
      },
      async blocksRange(from, to) { return delay(db.days.filter((b) => b.day >= from && b.day <= to).sort((a, b) => a.day.localeCompare(b.day) || sortBlocks(a, b))); },
      async logsRange(from, to) { return delay(db.logs.filter((l) => l.day >= from && l.day <= to)); },
      async endingSoon() { return delay(db.routine.map((r) => ({ title: r.title, start_time: r.start_time, active_from: r.active_from, active_until: r.active_until }))); },
      async errands(day) { return delay(db.errands.filter((e) => !e.done_at || e.done_day === day)); },
      async errandsDoneOn(day) { return delay(db.errands.filter((e) => e.done_day === day)); },
      async addErrand(title) { const e = { id: uid(), title, created_at: new Date().toISOString(), done_at: null, done_day: null }; db.errands.push(e); save(); return delay(e); },
      async setErrand(id, done, day) {
        const e = db.errands.find((x) => x.id === id);
        e.done_at = done ? new Date().toISOString() : null; e.done_day = done ? day : null; save(); return delay(e);
      },
      resetDemo() { localStorage.removeItem(KEY); },
    };
  }

  window.API = isConfigured && window.supabase ? liveApi() : demoApi();
  window.API.helpers = { toMin, blockMinutes };
})();
