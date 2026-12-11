// Remembers a player's games in this browser (IndexedDB), so they never have to download them twice.
// New games are merged with what's already saved. Nothing leaves the device.
import { splitPgns } from './analyze.js?v=20261211174400';

const DB = 'wsc-games', STORE = 'players';

function open() {
  return new Promise((res, rej) => {
    let req;
    try { req = indexedDB.open(DB, 1); } catch (e) { rej(e); return; }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'user' });
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}

function gameKey(pgn) {
  const get = (tag) => (pgn.match(new RegExp('\\[' + tag + ' "([^"]*)"\\]')) || [])[1] || '';
  const link = get('Link') || (get('Site').startsWith('http') ? get('Site') : '');
  return link || [get('White'), get('Black'), get('UTCDate') || get('Date'), get('UTCTime'), get('Result')].join('|');
}
function sortKey(pgn) {
  const get = (tag) => (pgn.match(new RegExp('\\[' + tag + ' "([^"]*)"\\]')) || [])[1] || '';
  return (get('UTCDate') || get('Date')) + ' ' + get('UTCTime');
}
// Merge PGN collections, newest first, keeping the version with moves when a game appears twice.
export function mergePgns(...texts) {
  const map = new Map();
  for (const t of texts) {
    if (!t) continue;
    for (const g of splitPgns(t)) {
      const k = gameKey(g);
      const prev = map.get(k);
      if (!prev || g.length > prev.length) map.set(k, g);
    }
  }
  return [...map.values()].sort((a, b) => (sortKey(b) > sortKey(a) ? 1 : -1));
}

export async function loadSaved(user) {
  if (!user) return null;
  try { return (await tx('readonly', (s) => s.get(user.trim().toLowerCase()))) || null; } catch (e) { return null; }
}
export async function listSaved() {
  try { return (await tx('readonly', (s) => s.getAll())) || []; } catch (e) { return []; }
}
// Saves games for `user`, merged with anything saved before. Returns the merged record.
export async function saveGames(user, platform, newText) {
  if (!user || !newText) return null;
  const key = user.trim().toLowerCase();
  const old = await loadSaved(key);
  const games = mergePgns(newText, old && old.pgn);
  const rec = { user: key, display: user.trim(), platform: platform || (old && old.platform) || null, pgn: games.join('\n\n'), count: games.length, savedAt: Date.now() };
  try { await tx('readwrite', (s) => s.put(rec)); } catch (e) { /* storage unavailable: still return merged data */ }
  return rec;
}
export async function forget(user) {
  try { await tx('readwrite', (s) => s.delete(user.trim().toLowerCase())); } catch (e) { /* ignore */ }
}
