// Saves the engine's work for each game so a game is analyzed only once (at that depth or deeper).
// Kept in this browser (IndexedDB) and, when signed in, in the user's account so every device shares it.
const DB = 'wsc-evals', STORE = 'games';

function open() {
  return new Promise((res, rej) => {
    let q;
    try { q = indexedDB.open(DB, 1); } catch (e) { rej(e); return; }
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
let dbp = null;
const db = () => (dbp = dbp || open().catch(() => null));
const idbGet = async (key) => { const d = await db(); if (!d) return null; return new Promise((res) => { try { const r = d.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } }); };
const idbPut = async (key, val) => { const d = await db(); if (!d) return; try { await new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(val, key); t.oncomplete = res; t.onerror = res; }); } catch (e) { /* storage full or unavailable */ } };
const idbAll = async () => { const d = await db(); if (!d) return []; return new Promise((res) => { try { const out = []; const r = d.transaction(STORE).objectStore(STORE).openCursor(); r.onsuccess = () => { const c = r.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); }; r.onerror = () => res(out); } catch (e) { res([]); } }); };

export function gameKey(g) {
  const h = g.headers || {};
  return g.link || [h.White, h.Black, h.UTCDate || h.Date, h.UTCTime, g.plies.length, g.plies.slice(-3).map((p) => p.san).join(' ')].join('|');
}

/* Compact text form for the account copy: one "c<cp>|m<mate>:<pv…>" entry per position, joined by ";" */
export function encodeEvals(evals) {
  return evals.map((x) => `${x.mate !== undefined ? 'm' + x.mate : 'c' + (x.cp | 0)}:${(x.pv && x.pv.length ? x.pv.slice(0, 6) : (x.best ? [x.best] : [])).join(' ')}`).join(';');
}
export function decodeEvals(text) {
  return text.split(';').map((s) => {
    const [v, pvs] = s.split(':');
    const pv = pvs ? pvs.split(' ').filter(Boolean) : [];
    const n = parseInt(v.slice(1), 10);
    return { ...(v[0] === 'm' ? { mate: n } : { cp: n }), best: pv[0] || null, pv };
  });
}
// local record: { mt, e: compact text, up: uploaded to account? }
const fromLocal = (v) => (typeof v.e === 'string' ? decodeEvals(v.e) : v.e.map((x) => ({ ...(x.m !== undefined ? { mate: x.m } : { cp: x.c }), best: x.b || null, pv: x.p || [] })));

let remote = null; // { push(items) } while signed in
let pending = new Map(), flushTimer = null;
export function setRemote(r) { remote = r; }

export async function getEvals(g, movetime) {
  const v = await idbGet(gameKey(g));
  // Reuse any saved analysis (from this device or another one) rather than starting over
  if (!v) return null;
  const evals = fromLocal(v);
  return evals.length === g.plies.length + 1 ? evals : null;
}
// Every saved analysis on this device at once (key -> evals), for loading them all in one quick pass
export async function allSavedEvals() {
  const out = new Map();
  for (const [k, v] of await idbAll()) { try { out.set(k, fromLocal(v)); } catch (e) { /* skip bad record */ } }
  return out;
}
export async function putEvals(g, movetime, evals) {
  const key = gameKey(g), e = encodeEvals(evals);
  await idbPut(key, { mt: movetime, e, at: Date.now(), up: false });
  if (remote) queueUpload(key, movetime, e);
}
function queueUpload(key, movetime, e) {
  pending.set(key, { game_key: key, movetime, evals: e });
  // send within 3 seconds (not "3 seconds after the last game": analysis never pauses that long)
  if (pending.size >= 25) { clearTimeout(flushTimer); flushTimer = null; flush(); }
  else if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 3000);
}
// Leaving or hiding the page (closing the tab, switching apps on a phone): send what's waiting
const flushNow = () => { if (pending.size) { clearTimeout(flushTimer); flushTimer = null; flush(); } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
window.addEventListener('pagehide', flushNow);
let flushing = false;
async function flush() {
  if (!remote || !pending.size) return;
  if (flushing) { if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 400); return; } // one batch at a time
  flushing = true;
  const items = [...pending.values()].slice(0, 200); items.forEach((it) => pending.delete(it.game_key));
  try {
    await remote.push(items);
    for (const it of items) { const v = await idbGet(it.game_key); if (v) await idbPut(it.game_key, { ...v, up: true }); }
    flushing = false;
    if (pending.size) flush();
  } catch (e) {
    flushing = false;
    if (e && ['PGRST205', '42P01', 'PGRST204'].includes(e.code)) { console.warn('Account has no analysis table yet; keeping analysis on this device only'); remote = null; return; }
    console.warn('Saving analysis to your account failed; will retry', e);
    items.forEach((it) => pending.set(it.game_key, it)); if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 30000);
  }
}
// Analysis downloaded from the account (another device's work) → this browser
export async function importRemote(rows) {
  for (const r of rows) {
    const v = await idbGet(r.game_key);
    if (!v || v.mt < r.movetime) await idbPut(r.game_key, { mt: r.movetime, e: r.evals, at: Date.now(), up: true });
  }
}
// Analysis done on this device before signing in (or before this feature) → the account
export async function uploadLocal() {
  if (!remote) return 0;
  let n = 0;
  for (const [key, v] of await idbAll()) {
    if (v.up) continue;
    queueUpload(key, v.mt, typeof v.e === 'string' ? v.e : encodeEvals(fromLocal(v)));
    n++;
  }
  return n;
}
