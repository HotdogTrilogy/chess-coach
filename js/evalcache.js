// Saves the engine's work for each game in this browser, so a game is only ever analyzed once
// (per depth setting or deeper). Results are small: one evaluation + best line per position.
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

export function gameKey(g) {
  const h = g.headers || {};
  return g.link || [h.White, h.Black, h.UTCDate || h.Date, h.UTCTime, g.plies.length, g.plies.slice(-3).map((p) => p.san).join(' ')].join('|');
}
// Engine results for a game, if saved at this depth or deeper and for the same moves
export async function getEvals(g, movetime) {
  const d = await db(); if (!d) return null;
  const v = await new Promise((res) => { try { const r = d.transaction(STORE).objectStore(STORE).get(gameKey(g)); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } });
  if (!v || v.mt < movetime || v.e.length !== g.plies.length + 1) return null;
  return v.e.map((x) => ({ ...(x.m !== undefined ? { mate: x.m } : { cp: x.c }), best: x.b || null, pv: x.p || [] }));
}
export async function putEvals(g, movetime, evals) {
  const d = await db(); if (!d) return;
  const e = evals.map((x) => ({ ...(x.mate !== undefined ? { m: x.mate } : { c: x.cp }), b: x.best || undefined, p: (x.pv || []).slice(0, 8) }));
  try { await new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put({ mt: movetime, e, at: Date.now() }, gameKey(g)); t.oncomplete = res; t.onerror = res; }); } catch (err) { /* storage full or unavailable: fine */ }
}
