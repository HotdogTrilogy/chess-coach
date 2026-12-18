// Puzzle progress: which puzzles you've solved or missed, and when missed ones come back for review.
// Kept in this browser, and in the account (puzzle_progress table) when signed in.

const DAY = 86400000;
const REVIEW_DAYS = [1, 3, 7, 21]; // after a miss: back tomorrow, then 3 days, a week, 3 weeks
let store = new Map(); // key -> { s: 'solved'|'missed', n: attempts, st: streak, due: ms|null, t: updated ms }
let localKey = 'wsc-pz-progress';
let remote = null; // { push(rows), pull() }
const dirty = new Set();
let pushTimer = null;
const listeners = new Set();

export const puzzleKey = (p) => p.ext ? 'lx:' + p.lid : p.fen.split(' ').slice(0, 4).join(' ') + '|' + (p.drill ? 'drill:' + p.played : (p.playedUci || p.played || ''));
export function onProgressChange(fn) { listeners.add(fn); }
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } });

function loadLocal() {
  store = new Map();
  try { const o = JSON.parse(localStorage.getItem(localKey) || '{}'); for (const k in o) store.set(k, o[k]); } catch (e) { /* ignore */ }
}
function saveLocal() {
  try { localStorage.setItem(localKey, JSON.stringify(Object.fromEntries(store))); } catch (e) { /* full: ignore */ }
}
loadLocal();

// A merged puzzle (same position from several games) also reads the progress of its other versions; newest wins
export function get(p) {
  let r = store.get(puzzleKey(p)) || null;
  if (p.alt) for (const k of p.alt) { const x = store.get(k); if (x && (!r || x.t > r.t)) r = x; }
  return r;
}
// 'new' | 'due' (missed, ready for review) | 'later' (missed, not due yet) | 'solved'
export function stateOf(p, now = Date.now()) {
  const r = get(p);
  if (!r) return 'new';
  if (r.s === 'solved') return 'solved';
  return !r.due || r.due <= now ? 'due' : 'later';
}

// result: 'clean' (solved first try, no hint) | 'missed' (wrong move, hint or shown answer)
export function record(p, result) {
  const k = puzzleKey(p), now = Date.now();
  const r = { ...(get(p) || { s: null, n: 0, st: 0, due: null, t: 0 }) };
  r.n++;
  if (result === 'clean') {
    if (r.s === 'missed') {
      r.st++;
      if (r.st >= REVIEW_DAYS.length) { r.s = 'solved'; r.due = null; }
      else r.due = now + REVIEW_DAYS[r.st] * DAY;
    } else { r.s = 'solved'; r.due = null; }
  } else { r.s = 'missed'; r.st = 0; r.due = now + REVIEW_DAYS[0] * DAY; }
  r.t = now;
  store.set(k, r);
  saveLocal();
  if (remote) { dirty.add(k); clearTimeout(pushTimer); pushTimer = setTimeout(flush, 1500); }
  emit();
}

// Repertoire moves: spaced repetition that keeps coming back at longer and longer gaps.
// ok=true: you knew it; ok=false: missed (back in 10 minutes); ok='seen': just learned (quiz it right away)
const REP_DAYS = [1, 3, 7, 14, 30, 60, 120];
export function recordRep(p, ok) {
  const k = puzzleKey(p), now = Date.now();
  const r = store.get(k) || { s: 'missed', n: 0, st: -1, due: now, t: 0 };
  r.n++; r.s = 'missed';
  if (ok === 'seen') { r.st = -1; r.due = now; }
  else if (ok) { r.st = Math.min(r.st + 1, REP_DAYS.length - 1); r.due = now + REP_DAYS[r.st] * DAY; }
  else { r.st = -1; r.due = now + 10 * 60000; }
  r.t = now;
  store.set(k, r); saveLocal();
  if (remote) { dirty.add(k); clearTimeout(pushTimer); pushTimer = setTimeout(flush, 1500); }
  emit();
}
// 'new' (never seen) | 'due' | 'later' (learned, not due yet); st = how many reviews in a row you got right
export function repState(p, now = Date.now()) { const r = get(p); if (!r) return 'new'; return !r.due || r.due <= now ? 'due' : 'later'; }
// A repertoire move you got wrong (or needed shown) and haven't got right since
export function repMissed(p) { const r = get(p); return !!r && r.st === -1 && r.n > 1; }
export function repStreak(p) { const r = get(p); return r ? r.st : -1; }

async function flush() {
  if (!remote || !dirty.size) return;
  const keys = [...dirty]; dirty.clear();
  try { await remote.push(keys.map((k) => ({ key: k, ...store.get(k) }))); }
  catch (e) {
    if (e && (e.code === 'PGRST205' || e.code === '42P01')) { console.warn('puzzle_progress table missing: progress is saved in this browser only'); remote = null; return; }
    keys.forEach((k) => dirty.add(k)); console.warn('Could not save puzzle progress', e);
  }
}

// Signed in: switch to this account's progress (browser copy + account copy, newest wins)
export async function useAccount(userId, api) {
  const guest = store;
  localKey = 'wsc-pz-progress:' + userId;
  loadLocal();
  // carry over anything done as a guest in this browser
  for (const [k, r] of guest) { const mine = store.get(k); if (!mine || r.t > mine.t) store.set(k, r); }
  remote = api;
  try {
    const rows = await api.pull();
    const remoteKeys = new Set();
    for (const row of rows) {
      remoteKeys.add(row.key);
      const mine = store.get(row.key);
      if (!mine || row.t > mine.t) store.set(row.key, { s: row.s, n: row.n, st: row.st, due: row.due, t: row.t });
      else if (mine.t > row.t) dirty.add(row.key);
    }
    for (const k of store.keys()) if (!remoteKeys.has(k)) dirty.add(k);
    saveLocal();
    flush();
  } catch (e) {
    if (e && (e.code === 'PGRST205' || e.code === '42P01')) { console.warn('puzzle_progress table missing: progress is saved in this browser only'); remote = null; }
    else console.warn('Could not load puzzle progress', e);
  }
  emit();
}
export function useGuest() { remote = null; dirty.clear(); localKey = 'wsc-pz-progress'; loadLocal(); emit(); }

// Order puzzles: new ones first (biggest mistakes first), then missed ones at the back (ready for review first,
// oldest miss first); solved last. stateFn lets the page pin puzzles you touched this visit so the list doesn't jump.
export function order(list, stateFn = (p) => stateOf(p)) {
  const rank = { new: 0, due: 1, later: 2, solved: 3 };
  return list.map((p, i) => ({ p, i, s: stateFn(p) })).sort((a, b) => rank[a.s] - rank[b.s] || ((a.s === 'due' || a.s === 'later') && get(a.p) && get(b.p) ? (get(a.p).due || 0) - (get(b.p).due || 0) : a.i - b.i)).map((x) => x.p);
}
export function counts(list, now = Date.now()) {
  const c = { new: 0, due: 0, later: 0, solved: 0 };
  for (const p of list) c[stateOf(p, now)]++;
  return c;
}
