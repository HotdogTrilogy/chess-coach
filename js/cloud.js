// Accounts: sign-in (Supabase), the user's saved games, and keeping them up to date.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=20261218141701';
import { makeSync } from './synccore.js?v=20261218141701';

let db = null;
export async function client() {
  if (db) return db;
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    // Is the database reachable from this page? (It isn't inside Claude's preview.)
    const probe = await Promise.race([fetch(SUPABASE_URL + '/auth/v1/health', { headers: { apikey: SUPABASE_KEY } }).then((r) => r.ok || r.status < 500), new Promise((r) => setTimeout(() => r(false), 6000))]).catch(() => false);
    if (!probe) { db = null; return null; }
    return db;
  } catch (e) { console.warn('Accounts unavailable', e); db = null; return null; }
}

/* ---------- auth ---------- */
// Fresh copy of the signed-in user from the server (picks up changes made in Supabase since sign-in)
export async function refreshedUser() { const c = await client(); if (!c) return null; try { const { data } = await c.auth.getUser(); return data && data.user ? data.user : null; } catch (e) { return null; } }
export async function currentUser() { const c = await client(); if (!c) return null; const { data } = await c.auth.getSession(); return data.session ? data.session.user : null; }
export async function signUp(email, password) {
  const c = await client();
  const { data, error } = await c.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
  if (!data.session) throw new Error('Check your email to confirm your account, then sign in.');
  return data.user;
}
export async function signIn(email, password) { const c = await client(); const { data, error } = await c.auth.signInWithPassword({ email, password }); if (error) throw error; return data.user; }
export async function signOut() { const c = await client(); await c.auth.signOut(); }
export async function sendReset(email) { const c = await client(); const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }); if (error) throw error; }
export async function setPassword(password) { const c = await client(); const { error } = await c.auth.updateUser({ password }); if (error) throw error; }
export async function onAuth(fn) { const c = await client(); if (c) c.auth.onAuthStateChange((event, session) => fn(event, session ? session.user : null)); }
export async function deleteAccount(userId) { const c = await client(); const { error } = await c.rpc('delete_my_account'); if (error) throw error; await mirrorClear(userId); await c.auth.signOut(); }

/* ---------- puzzle progress ---------- */
export async function pushPuzzleProgress(userId, items) {
  const c = await client();
  for (let i = 0; i < items.length; i += 200) {
    const { error } = await c.from('puzzle_progress').upsert(items.slice(i, i + 200).map((r) => ({
      user_id: userId, puzzle_key: r.key, status: r.s, attempts: r.n || 0, streak: r.st || 0,
      due_at: r.due ? new Date(r.due).toISOString() : null, changed_at: new Date(r.t || Date.now()).toISOString(),
    })), { onConflict: 'user_id,puzzle_key' });
    if (error) throw error;
  }
}
export async function pullPuzzleProgress(userId) {
  const c = await client();
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.from('puzzle_progress').select('puzzle_key, status, attempts, streak, due_at, changed_at').eq('user_id', userId).order('puzzle_key').range(from, from + 999);
    if (error) throw error;
    for (const r of data) out.push({ key: r.puzzle_key, s: r.status, n: r.attempts, st: r.streak, due: r.due_at ? Date.parse(r.due_at) : null, t: Date.parse(r.changed_at) });
    if (data.length < 1000) break;
  }
  return out;
}

// Daily 5 progress rides along on the sign-in record too
export async function savePRating(prating) { const c = await client(); const { error } = await c.auth.updateUser({ data: { prating } }); if (error) throw error; }
export async function saveDaily(daily) { const c = await client(); const { error } = await c.auth.updateUser({ data: { daily } }); if (error) throw error; }

// Board and pieces settings ride along on the sign-in record (no table needed)
export async function saveRepEdits(rep) { const c = await client(); const { error } = await c.auth.updateUser({ data: { rep } }); if (error) throw error; }
export async function saveBoardPrefs(prefs) { const c = await client(); const { error } = await c.auth.updateUser({ data: { board: prefs } }); if (error) throw error; }

/* ---------- profile ---------- */
export async function getProfile(userId) {
  const c = await client();
  const { data, error } = await c.from('profiles').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}
export async function saveProfile(userId, chesscom, lichess) {
  const c = await client();
  const { error } = await c.from('profiles').upsert({ user_id: userId, chesscom: chesscom || null, lichess: lichess || null, last_seen: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}
export async function touch(userId) { const c = await client(); await c.from('profiles').update({ last_seen: new Date().toISOString() }).eq('user_id', userId); }
// Drop a site's saved games (e.g. when the username for it changes)
export async function unlink(userId, platform) {
  const c = await client();
  await c.from('games').delete().eq('user_id', userId).eq('platform', platform);
  await c.from('sync_state').delete().eq('user_id', userId).eq('platform', platform);
  const m = await mirrorGet(userId);
  if (m) { m.rows = m.rows.filter((r) => r.platform !== platform); await mirrorPut(userId, m); }
}

/* ---------- local copy of the user's games (saves downloads on every visit) ---------- */
function idb() {
  return new Promise((res, rej) => {
    const q = indexedDB.open('wsc-cloud', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('mirror');
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
async function mirrorGet(userId) { try { const d = await idb(); return await new Promise((res) => { const r = d.transaction('mirror').objectStore('mirror').get(userId); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch (e) { return null; } }
async function mirrorPut(userId, val) { try { const d = await idb(); await new Promise((res) => { const t = d.transaction('mirror', 'readwrite'); t.objectStore('mirror').put(val, userId); t.oncomplete = res; t.onerror = res; }); } catch (e) { /* no storage: fine */ } }
async function mirrorClear(userId) { try { const d = await idb(); await new Promise((res) => { const t = d.transaction('mirror', 'readwrite'); t.objectStore('mirror').delete(userId); t.oncomplete = res; t.onerror = res; }); } catch (e) { /* ignore */ } }

function mergeRows(base, add) {
  const map = new Map(base.map((r) => [r.platform + r.game_id, r]));
  for (const r of add) {
    const k = r.platform + r.game_id; const old = map.get(k);
    if (!old) map.set(k, r);
    else if (r.pgn && !old.pgn) map.set(k, { ...old, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined)) });
  }
  return [...map.values()].sort((a, b) => (b.ended_at || b.started_at || '').localeCompare(a.ended_at || a.started_at || ''));
}

/* ---------- the sync manager ---------- */
// Keeps `games` (all of the user's games) current and calls back as things change.
export class GameLibrary {
  constructor(user, profile, { onChange, onStatus, onNewGames }) {
    this.user = user; this.profile = profile;
    this.onChange = onChange || (() => {}); this.onStatus = onStatus || (() => {}); this.onNewGames = onNewGames || (() => {});
    this.rows = []; this.stopped = false; this.busy = false; this.backfill = {};
  }
  platforms() { return ['chesscom', 'lichess'].filter((p) => this.profile && this.profile[p]); }
  async sync() { const c = await client(); return makeSync({ db: c, userId: this.user.id }); }

  // Load the local copy, then fetch anything the server has that this device doesn't.
  async load() {
    const c = await client();
    const m = await mirrorGet(this.user.id);
    this.rows = m ? m.rows : [];
    const since = (m && m.lastInserted) || '';
    let latest = since;
    const fresh = [];
    for (let from = 0; ; from += 1000) {
      // Only rows added to the server since this device last looked (new games, or history the background job downloaded)
      let q = c.from('games').select('*').eq('user_id', this.user.id).order('inserted_at', { ascending: true }).order('game_id').range(from, from + 999);
      if (since) q = q.gt('inserted_at', since);
      const { data, error } = await q;
      if (error) throw error;
      for (const { user_id, ...r } of data) { fresh.push(r); if (r.inserted_at > latest) latest = r.inserted_at; }
      if (data.length < 1000) break;
    }
    this.lastInserted = latest;
    this.lastSync = Date.now();
    await this.add(fresh, false);
    return this.rows;
  }
  async add(rows, notify = true) {
    if (!rows.length) { await mirrorPut(this.user.id, { rows: this.rows, lastInserted: this.lastInserted || '', savedAt: Date.now() }); return; }
    const before = this.rows.length;
    this.rows = mergeRows(this.rows, rows);
    await mirrorPut(this.user.id, { rows: this.rows, lastInserted: this.lastInserted || '', savedAt: Date.now() });
    if (notify && this.rows.length !== before) this.onChange(this.rows);
  }
  // Right after sign-up: newest 60 games per site, then everything else in the background.
  async firstDownload() {
    const s = await this.sync();
    for (const p of this.platforms()) {
      const st = await s.getState(p);
      if (st && st.username.toLowerCase() === this.profile[p].toLowerCase()) continue;
      this.onStatus(`Downloading your latest ${p === 'lichess' ? 'Lichess' : 'Chess.com'} games`);
      const rows = await s.initial(p, this.profile[p]);
      await this.add(rows, false);
    }
    this.onStatus('');
  }
  // New games since last time (on open and every few minutes)
  async checkNew() {
    if (this.busy) return [];
    this.busy = true;
    try {
      const s = await this.sync();
      const found = [];
      for (const p of this.platforms()) {
        try { found.push(...await s.incremental(p)); } catch (e) { console.warn('Sync failed for', p, e); }
      }
      if (found.length) {
        await this.add(found);
        this.onNewGames(found);
      }
      return found;
    } finally { this.busy = false; this.lastSync = Date.now(); }
  }
  // Download the rest of the history while the page is open (the server job also does this).
  async runBackfill() {
    const s = await this.sync();
    for (const p of this.platforms()) {
      for (;;) {
        if (this.stopped) return;
        const st = await s.getState(p);
        if (!st || st.backfill_done) break;
        this.backfill[p] = true;
        this.onStatus(`Downloading ${p === 'lichess' ? 'Lichess' : 'Chess.com'} history · ${this.rows.filter((r) => r.platform === p).length.toLocaleString()} games`);
        let res;
        try { res = await s.backfillStep(p, 2); } catch (e) { console.warn('History download paused', e); this.onStatus(''); return; }
        await this.add(res.rows);
        if (res.done) break;
        await new Promise((r) => setTimeout(r, 400));
      }
      // Games saved earlier without their moves: fetch the moves so every game can be analyzed
      for (;;) {
        if (this.stopped) return;
        const missing = this.rows.filter((r) => r.platform === p && r.pgn === null).length;
        if (!missing) break;
        this.backfill[p] = true;
        this.onStatus(`Downloading moves · ${missing.toLocaleString()} older games left`);
        let res;
        try { res = await s.fillPgnStep(p, 3); } catch (e) { console.warn('Move download paused', e); this.onStatus(''); return; }
        if (res.rows.length) await this.add(res.rows.map((r) => ({ ...r, platform: p })));
        // mark games the site no longer has, locally too, so the count goes down
        if (res.done) { this.rows.forEach((r) => { if (r.platform === p && r.pgn === null) r.pgn = ''; }); await this.add([], false); break; }
        if (!res.rows.length) break; // nothing more could be fetched right now
        await new Promise((r) => setTimeout(r, 400));
      }
      this.backfill[p] = false;
    }
    this.onStatus('');
  }
  startPolling(minutes = 3) {
    this.stopPolling();
    this.timer = setInterval(() => { if (!document.hidden) this.checkNew(); }, minutes * 60000);
    this.visHandler = () => { if (!document.hidden) this.checkNew(); };
    document.addEventListener('visibilitychange', this.visHandler);
  }
  stopPolling() { clearInterval(this.timer); if (this.visHandler) document.removeEventListener('visibilitychange', this.visHandler); }
  stop() { this.stopped = true; this.stopPolling(); }
}

/* ---------- saved engine analysis (shared by all of a user's devices) ---------- */
export async function pushAnalyses(userId, items) {
  const c = await client();
  for (let i = 0; i < items.length; i += 100) {
    const { error } = await c.from('analyses').upsert(items.slice(i, i + 100).map((it) => ({ ...it, user_id: userId })), { onConflict: 'user_id,game_key' });
    if (error) throw error;
  }
}
// Everything changed since `since` (ISO time), oldest first; returns { rows, latest }
export async function pullAnalyses(userId, since) {
  const c = await client();
  const rows = []; let latest = since || '';
  for (let from = 0; ; from += 500) {
    let q = c.from('analyses').select('game_key, movetime, evals, updated_at').eq('user_id', userId).order('updated_at', { ascending: true }).order('game_key').range(from, from + 499);
    if (since) q = q.gt('updated_at', since);
    const { data, error } = await q;
    if (error) throw error;
    for (const r of data) { rows.push(r); if (r.updated_at > latest) latest = r.updated_at; }
    if (data.length < 500) break;
  }
  return { rows, latest };
}

/* ---------- AI coach (Supabase Edge Function "coach") ---------- */
async function coachCall(body, signal) {
  const c = await client(); if (!c) throw new Error('no_accounts');
  const { data } = await c.auth.getSession();
  const token = data && data.session && data.session.access_token;
  if (!token) { const e = new Error('not_signed_in'); e.code = 'not_signed_in'; throw e; }
  return fetch(SUPABASE_URL + '/functions/v1/coach', {
    method: 'POST', signal,
    headers: { Authorization: 'Bearer ' + token, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
// { enabled, used, limit } or null when this account can't use the coach (or it isn't set up)
export async function coachStatus() {
  try {
    const r = await coachCall({ check: true });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.enabled ? j : null;
  } catch (e) { return null; }
}
// Streams the coach's reply; onText gets the text so far. Resolves with the full text.
export async function coachAsk({ mode, data, messages }, onText, signal) {
  const r = await coachCall({ mode, data, messages }, signal);
  if (!r.ok) {
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    const err = new Error(j.error || 'coach_error'); err.code = j.error || 'coach_error'; err.limit = j.limit; throw err;
  }
  const reader = r.body.getReader(); const dec = new TextDecoder();
  let buf = '', text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
      if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { text += ev.delta.text; onText(text); }
      else if (ev.type === 'error') { const err = new Error('ai_error'); err.code = 'ai_error'; throw err; }
    }
  }
  return text;
}

/* ---------- feedback ---------- */
export async function sendFeedback({ message, page, contact }) {
  const c = await client(); if (!c) throw new Error('no_accounts');
  const { data } = await c.auth.getSession();
  const uid = data && data.session ? data.session.user.id : null;
  const { error } = await c.from('feedback').insert({ user_id: uid, message: message.slice(0, 2000), page: (page || '').slice(0, 100), contact: contact ? contact.slice(0, 200) : null });
  if (error) throw error;
}
// Activity log for the admin view: one small counter row per user per day (needs supabase/activity.sql; quietly does nothing without it)
let puzzleQueue = 0, puzzleTimer = null;
export async function logActivity(kind, n = 1) {
  try {
    const c = await client(); if (!c) return;
    const { data } = await c.auth.getSession(); if (!data || !data.session) return;
    await c.rpc('log_activity', { kind, n });
  } catch (e) { /* activity is best-effort */ }
}
// Puzzle attempts are batched so a run of puzzles is one call, not one per move
export function logPuzzle() {
  puzzleQueue++;
  clearTimeout(puzzleTimer);
  puzzleTimer = setTimeout(flushPuzzles, 20000);
}
function flushPuzzles() { clearTimeout(puzzleTimer); if (!puzzleQueue) return; const n = puzzleQueue; puzzleQueue = 0; logActivity('puzzle', n); logGuest('puzzle', n); }
// Without an account: a random ID for this browser (no name, email or IP) plus the public usernames being analyzed
function deviceId() {
  try {
    let id = localStorage.getItem('wsc-device');
    if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)); localStorage.setItem('wsc-device', id); }
    return id;
  } catch (e) { return null; }
}
function guestNames() {
  try { const p = JSON.parse(localStorage.getItem('wsc-prefs') || '{}'); return p.user ? { [p.platform === 'lichess' ? 'lichess' : 'chesscom']: p.user } : {}; } catch (e) { return {}; }
}
export async function logGuest(kind, n = 1) {
  try {
    const c = await client(); if (!c) return;
    const { data } = await c.auth.getSession(); if (data && data.session) return; // signed in: counted with the account instead
    const device = deviceId(); if (!device) return;
    const names = guestNames();
    await c.rpc('log_guest', { device, kind, chesscom: names.chesscom || null, lichess: names.lichess || null, n });
  } catch (e) { /* activity is best-effort */ }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) flushPuzzles(); });
export async function adminActivity() {
  const c = await client(); if (!c) throw new Error('no_accounts');
  try { await c.auth.refreshSession(); } catch (e) { /* use the current session */ }
  const { data, error } = await c.rpc('admin_activity');
  if (error) throw error;
  return data;
}
// Feedback inbox (admin accounts only; the database checks the admin flag)
export async function feedbackDone(id, done) {
  const c = await client(); if (!c) throw new Error('no_accounts');
  const { error } = await c.rpc('admin_feedback_done', { fid: id, is_done: !!done });
  if (error) throw error;
}
// Open (not checked off) notes, for the inbox badge. Falls back to counting the inbox if the newer SQL isn't run yet.
export async function feedbackOpenCount() {
  const c = await client(); if (!c) return 0;
  const { data, error } = await c.rpc('admin_feedback_open');
  if (!error) return data || 0;
  const r = await c.rpc('admin_feedback');
  return r.error ? 0 : (r.data || []).filter((x) => !x.done).length;
}
export async function adminFeedback() {
  const c = await client(); if (!c) throw new Error('no_accounts');
  try { await c.auth.refreshSession(); } catch (e) { /* use the current session */ } // pick up an admin flag set since sign-in
  const { data, error } = await c.rpc('admin_feedback');
  if (error) throw error;
  return data || [];
}
