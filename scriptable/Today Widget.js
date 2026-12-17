// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: check-circle;

// Today widget: shows your current routine block and lets you check blocks off
// from the Home Screen. Reads and writes the same Supabase data as the web app.
//
// Setup: run this script once inside Scriptable. It asks for your Supabase URL,
// anon key, email and password and stores them in the iOS Keychain (not in this file).
// Then add a Scriptable widget (small, medium or large), choose this script,
// and set "When Interacting" to "Run Script".

const WEB_APP_URL = 'https://YOUR-GITHUB-USERNAME.github.io/daily-routine/'; // ← your GitHub Pages URL
const RESET_HOUR = 4;
const K = { url: 'today.supabaseUrl', key: 'today.anonKey', email: 'today.email', pw: 'today.password', session: 'today.session' };

const C = {
  ground: Color.dynamic(new Color('#FFFFFF'), new Color('#1A1D23')),
  ink: Color.dynamic(new Color('#14161B'), new Color('#ECEEF2')),
  muted: Color.dynamic(new Color('#5B6170'), new Color('#A3A9B6')),
  track: Color.dynamic(new Color('#EEF0F3'), new Color('#262A32')),
  accent: Color.dynamic(new Color('#2348C9'), new Color('#7D97F0')),
  nowBg: Color.dynamic(new Color('#14161B'), new Color('#ECEEF2')),
  nowInk: Color.dynamic(new Color('#FFFFFF'), new Color('#14161B')),
  nowMuted: Color.dynamic(new Color('#A9AFBD'), new Color('#4A505E')),
};

// ───────────── Time helpers (same rules as the web app) ─────────────
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (t) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
function logicalNow() {
  const now = new Date();
  const day = localDate(new Date(now.getTime() - RESET_HOUR * 3600e3));
  const [y, m, d] = day.split('-').map(Number);
  return { day, nowMin: Math.floor((now - new Date(y, m - 1, d)) / 60000) };
}
const clock = (t) => { const m = toMin(t); let h = Math.floor(m / 60) % 12; if (h === 0) h = 12; return m % 60 ? `${h}:${pad(m % 60)}` : `${h}`; };
const timeLabel = (b) => (b.end_time ? `${clock(b.start_time)}–${clock(b.end_time)}` : `~${clock(b.start_time)}`);
const dur = (m) => { const h = Math.floor(m / 60); return h ? `${h}h ${pad(m % 60)}m` : `${m}m`; };
const isChecked = (b) => b.status === 'done' || b.status === 'auto';

// ───────────── Supabase over REST ─────────────
function creds() {
  const need = [K.url, K.key, K.email, K.pw];
  if (!need.every((k) => Keychain.contains(k))) return null;
  return { url: Keychain.get(K.url).replace(/\/$/, ''), key: Keychain.get(K.key), email: Keychain.get(K.email), pw: Keychain.get(K.pw) };
}

async function http(method, url, headers, body) {
  const r = new Request(url);
  r.method = method; r.headers = headers; r.timeoutInterval = 15;
  if (body !== undefined) r.body = JSON.stringify(body);
  const text = await r.loadString();
  const status = r.response && r.response.statusCode;
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
  if (status >= 400) throw new Error((json && (json.message || json.error_description || json.msg)) || `HTTP ${status}`);
  return json;
}

async function token(c) {
  let s = null;
  if (Keychain.contains(K.session)) { try { s = JSON.parse(Keychain.get(K.session)); } catch (e) { s = null; } }
  if (s && s.expires_at * 1000 > Date.now() + 60e3) return s.access_token;
  const h = { apikey: c.key, 'Content-Type': 'application/json' };
  let fresh = null;
  if (s && s.refresh_token) {
    try { fresh = await http('POST', `${c.url}/auth/v1/token?grant_type=refresh_token`, h, { refresh_token: s.refresh_token }); } catch (e) { fresh = null; }
  }
  if (!fresh) fresh = await http('POST', `${c.url}/auth/v1/token?grant_type=password`, h, { email: c.email, password: c.pw });
  const saved = { access_token: fresh.access_token, refresh_token: fresh.refresh_token, expires_at: fresh.expires_at || Math.floor(Date.now() / 1000) + fresh.expires_in };
  Keychain.set(K.session, JSON.stringify(saved));
  return saved.access_token;
}

async function client(c) {
  const t = await token(c);
  const h = { apikey: c.key, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' };
  return {
    rpc: (fn, args) => http('POST', `${c.url}/rest/v1/rpc/${fn}`, h, args),
    get: (path) => http('GET', `${c.url}/rest/v1/${path}`, h),
  };
}

// ───────────── Setup (run in the app) ─────────────
async function setup() {
  const a = new Alert();
  a.title = 'Connect to Supabase';
  a.message = 'Saved in your iOS Keychain. Use the same user you sign into the web app with.';
  a.addTextField('Project URL (https://….supabase.co)', Keychain.contains(K.url) ? Keychain.get(K.url) : '');
  a.addTextField('Anon (public) key', Keychain.contains(K.key) ? Keychain.get(K.key) : '');
  a.addTextField('Email', Keychain.contains(K.email) ? Keychain.get(K.email) : '');
  a.addSecureTextField('Password', '');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  if ((await a.present()) === -1) return false;
  const [url, key, email, pw] = [0, 1, 2, 3].map((i) => a.textFieldValue(i).trim());
  if (!url || !key || !email) return false;
  Keychain.set(K.url, url); Keychain.set(K.key, key); Keychain.set(K.email, email);
  if (pw) Keychain.set(K.pw, pw);
  if (Keychain.contains(K.session)) Keychain.remove(K.session);
  return true;
}

// ───────────── Widget actions (buttons and toggles) ─────────────
async function handleAction(api) {
  const action = typeof args !== 'undefined' && args.widgetAction;
  if (!action || !action.id) return;
  const [kind, id] = action.id.split(':');
  if (kind === 'block') {
    const on = action.isOn !== undefined ? action.isOn : true;
    if (on) await api.rpc('complete_block', { p_id: id });
    else await api.rpc('reset_block', { p_id: id, p_status: 'pending' });
  }
}

// ───────────── Drawing ─────────────
function text(stack, s, size, color, weight, mono) {
  const t = stack.addText(s);
  t.font = mono ? Font.mediumMonospacedSystemFont(size) : weight === 'bold' ? Font.boldRoundedSystemFont(size) : weight === 'medium' ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = 2;
  return t;
}

function progressBar(stack, frac, width, color, track) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, 6); ctx.opaque = false; ctx.respectScreenScale = true;
  const p = new Path(); p.addRoundedRect(new Rect(0, 0, width, 6), 3, 3); ctx.addPath(p); ctx.setFillColor(track); ctx.fillPath();
  const w = Math.max(6, Math.min(1, frac) * width);
  const q = new Path(); q.addRoundedRect(new Rect(0, 0, w, 6), 3, 3); ctx.addPath(q); ctx.setFillColor(color); ctx.fillPath();
  const img = stack.addImage(ctx.getImage()); img.imageSize = new Size(width, 6);
}

function toggleLabel(b, acts) {
  if (b.kind === 'choice') {
    const a = acts.find((x) => x.id === b.default_option);
    return `${timeLabel(b)}  ${b.title} (${a ? a.label : 'default'})`;
  }
  return `${timeLabel(b)}  ${b.title}`;
}

function addBlockControl(w, b, acts) {
  const label = toggleLabel(b, acts);
  if (typeof w.addToggle === 'function') w.addToggle(label, isChecked(b), { id: `block:${b.id}` });
  else text(w, `${isChecked(b) ? '✓' : '○'} ${label}`, 13, C.ink, 'medium');
}

function build(data, family) {
  const { blocks, acts, logs, nowMin } = data;
  const cur = blocks.find((b) => b.end_time && toMin(b.start_time) <= nowMin && nowMin < toMin(b.end_time));
  const upcoming = blocks.filter((b) => toMin(b.start_time) > nowMin && b.status === 'pending');
  const signal = acts.find((a) => a.is_signal);
  const sigMin = signal ? logs.filter((l) => l.activity_id === signal.id).reduce((s, l) => s + l.minutes, 0) : 0;
  const doneCount = blocks.filter(isChecked).length;

  const w = new ListWidget();
  w.url = WEB_APP_URL + '#today';
  w.refreshAfterDate = new Date(Date.now() + 10 * 60e3);
  w.setPadding(14, 14, 14, 14);

  if (family === 'small') {
    w.backgroundColor = C.nowBg;
    text(w, cur ? `Now · ${timeLabel(cur)}` : 'Free time', 11, C.nowMuted, null, true);
    w.addSpacer();
    text(w, cur ? cur.title : upcoming[0] ? `Next: ${upcoming[0].title}` : 'Done for today', 18, C.nowInk, 'bold');
    if (cur) text(w, `${dur(toMin(cur.end_time) - nowMin)} left`, 12, C.nowMuted);
    w.addSpacer();
    if (signal && signal.daily_target_min) {
      text(w, `${signal.label}: ${dur(sigMin)} / ${dur(signal.daily_target_min)}`, 11, C.nowMuted);
      w.addSpacer(4);
      progressBar(w, sigMin / signal.daily_target_min, 130, C.accent, C.nowMuted);
    }
    if (cur && cur.kind === 'choice' && cur.status === 'pending') w.url = WEB_APP_URL + '#log';
    return w;
  }

  w.backgroundColor = C.ground;
  const head = w.addStack(); head.centerAlignContent();
  const left = head.addStack(); left.layoutVertically();
  text(left, cur ? `Now · ${timeLabel(cur)}` : 'Free time', 11, C.muted, null, true);
  text(left, cur ? cur.title : upcoming[0] ? `Next: ${upcoming[0].title}` : 'Done for today', 17, C.ink, 'bold');
  head.addSpacer();
  const right = head.addStack(); right.layoutVertically();
  text(right, `${doneCount}/${blocks.length}`, 13, C.ink, null, true);
  if (signal) text(right, dur(sigMin), 11, C.accent, null, true);
  w.addSpacer(8);

  // Controls: the current block (if unchecked) plus what's next.
  const controls = [];
  if (cur && cur.status === 'pending') controls.push(cur);
  for (const b of upcoming) if (!controls.includes(b)) controls.push(b);
  const max = family === 'medium' ? 2 : family === 'large' ? 6 : 8;
  controls.slice(0, max).forEach((b) => addBlockControl(w, b, acts));
  if (!controls.length) text(w, 'Nothing left to check off today.', 13, C.muted);

  w.addSpacer();
  if (cur && cur.kind === 'choice' && cur.status === 'pending') text(w, 'Tap the widget to split this block', 11, C.muted);
  else if (controls.length > max) text(w, `+${controls.length - max} more in the app`, 11, C.muted);
  if (cur && cur.kind === 'choice' && cur.status === 'pending') w.url = WEB_APP_URL + '#log';
  return w;
}

function errorWidget(message) {
  const w = new ListWidget();
  w.backgroundColor = C.ground;
  w.setPadding(14, 14, 14, 14);
  text(w, 'Today', 15, C.ink, 'bold');
  w.addSpacer(6);
  text(w, message, 12, C.muted);
  w.url = WEB_APP_URL;
  return w;
}

// ───────────── Main ─────────────
async function main() {
  if (!config.runsInWidget && !creds()) { if (!(await setup())) return; }
  else if (!config.runsInWidget) {
    const a = new Alert(); a.title = 'Today widget'; a.addAction('Preview widget'); a.addAction('Change account'); a.addCancelAction('Close');
    const choice = await a.present();
    if (choice === -1) return;
    if (choice === 1 && !(await setup())) return;
  }
  const c = creds();
  const family = config.widgetFamily || 'medium';
  let widget;
  if (!c) widget = errorWidget('Open Scriptable and run this script once to connect it to Supabase.');
  else {
    try {
      const api = await client(c);
      await handleAction(api);
      const { day, nowMin } = logicalNow();
      const [blocks, acts, logs] = await Promise.all([
        api.rpc('ensure_today', { p_day: day, p_now_min: nowMin }),
        api.get('activities?select=*&order=sort'),
        api.get(`time_logs?select=activity_id,minutes&day=eq.${day}`),
      ]);
      widget = build({ blocks, acts, logs, nowMin }, family);
    } catch (e) {
      widget = errorWidget(`Couldn’t load your day: ${e.message}. Check your connection, or run the script in Scriptable to re-enter your login.`);
    }
  }
  if (config.runsInWidget) Script.setWidget(widget);
  else if (family === 'small') await widget.presentSmall();
  else if (family === 'large') await widget.presentLarge();
  else await widget.presentMedium();
  Script.complete();
}

await main();
