// Game download + save logic, shared by the web app (signed-in user) and the
// background job (service key). `db` is a supabase-js client.
import { chesscomRow, lichessRow, parseNdjson } from './gamerows.js';

const CC = 'https://api.chess.com/pub/player/';
const LI = 'https://lichess.org/api/games/user/';
export const FIRST_BATCH = 60;      // games downloaded right after sign-up
const BACKFILL_PAGE = 500;          // Lichess games per history request

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const monthOf = (url) => url.split('/games/')[1]; // "2026/12"
const isoMonth = (iso) => iso.slice(0, 7).replace('-', '/');

export function makeSync({ db, userId, fetchImpl = (...a) => fetch(...a), headers = {}, pause = 0 }) {
  async function request(url, accept) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (pause) await sleep(pause);
      let r;
      try { r = await fetchImpl(url, { headers: { ...headers, ...(accept ? { Accept: accept } : {}) } }); }
      catch (e) { if (attempt === 3) throw e; await sleep(1500 * (attempt + 1)); continue; }
      if (r.status === 404 || r.status === 410) throw Object.assign(new Error('Not found: ' + url), { notFound: true });
      if (r.status === 429) { await sleep(url.includes('lichess') ? 61000 : 5000 * (attempt + 1)); continue; }
      if (r.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      return r;
    }
    throw new Error('Too many retries: ' + url);
  }
  const getJson = async (url) => (await request(url)).json();
  const getNdjson = async (url) => parseNdjson(await (await request(url, 'application/x-ndjson')).text());

  async function saveRows(rows) {
    for (let i = 0; i < rows.length; i += 500) {
      const batch = rows.slice(i, i + 500).map((r) => ({ ...r, user_id: userId }));
      const { error } = await db.from('games').upsert(batch, { onConflict: 'user_id,platform,game_id', ignoreDuplicates: true });
      if (error) throw error;
    }
  }
  async function getState(platform) {
    const { data, error } = await db.from('sync_state').select('*').eq('user_id', userId).eq('platform', platform).maybeSingle();
    if (error) throw error;
    return data;
  }
  async function setState(platform, patch) {
    const { error } = await db.from('sync_state').upsert({ user_id: userId, platform, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id,platform' });
    if (error) throw error;
  }
  const maxIso = (rows, key, cur) => rows.reduce((m, r) => (r[key] && (!m || r[key] > m) ? r[key] : m), cur || null);

  /* ---------- first download: newest 60 games ---------- */
  async function initial(platform, username) {
    const u = encodeURIComponent(username.trim().toLowerCase());
    if (platform === 'chesscom') {
      const { archives = [] } = await getJson(`${CC}${u}/games/archives`);
      let rows = [], cursor = null, i = archives.length - 1;
      for (; i >= 0 && rows.filter((r) => r.pgn).length < FIRST_BATCH; i--) {
        const { games = [] } = await getJson(archives[i]);
        const month = games.map((g) => chesscomRow(g, username, true)).filter(Boolean)
          .sort((a, b) => (b.ended_at || '').localeCompare(a.ended_at || ''));
        const room = FIRST_BATCH - rows.filter((r) => r.pgn).length;
        month.forEach((r, k) => { if (k >= room) r.pgn = null; });
        rows = rows.concat(month);
        cursor = archives[i];
      }
      await saveRows(rows);
      await setState(platform, { username, newest_at: maxIso(rows, 'ended_at'), backfill_cursor: cursor, backfill_done: i < 0 });
      return rows;
    }
    const raw = await getNdjson(`${LI}${u}?max=${FIRST_BATCH}&moves=true&pgnInJson=true&clocks=true&opening=true`);
    const rows = raw.map((g) => lichessRow(g, username, true)).filter(Boolean);
    const oldest = raw.reduce((m, g) => Math.min(m, g.createdAt || Infinity), Infinity);
    await saveRows(rows);
    await setState(platform, { username, newest_at: maxIso(rows, 'started_at'), backfill_cursor: isFinite(oldest) ? String(oldest) : null, backfill_done: raw.length < FIRST_BATCH });
    return rows;
  }

  /* ---------- history: older games, a little at a time ---------- */
  async function backfillStep(platform, maxRequests = 3) {
    const st = await getState(platform);
    if (!st || st.backfill_done) return { rows: [], done: true };
    const u = encodeURIComponent(st.username.trim().toLowerCase());
    let rows = [], done = false, cursor = st.backfill_cursor;
    if (platform === 'chesscom') {
      const { archives = [] } = await getJson(`${CC}${u}/games/archives`);
      let idx = cursor ? archives.indexOf(cursor) - 1 : archives.length - 1;
      if (cursor && archives.indexOf(cursor) === -1) idx = archives.filter((a) => monthOf(a) < monthOf(cursor)).length - 1;
      for (let n = 0; n < maxRequests && idx >= 0; n++, idx--) {
        const { games = [] } = await getJson(archives[idx]);
        const month = games.map((g) => chesscomRow(g, st.username, false)).filter(Boolean);
        await saveRows(month);
        rows = rows.concat(month);
        cursor = archives[idx];
      }
      done = idx < 0;
    } else {
      for (let n = 0; n < maxRequests; n++) {
        const until = cursor ? `&until=${Math.floor(Number(cursor)) - 1}` : '';
        const raw = await getNdjson(`${LI}${u}?max=${BACKFILL_PAGE}&moves=false&opening=true${until}`);
        const page = raw.map((g) => lichessRow(g, st.username, false)).filter(Boolean);
        await saveRows(page);
        rows = rows.concat(page);
        if (raw.length) cursor = String(raw.reduce((m, g) => Math.min(m, g.createdAt || Infinity), Infinity));
        if (raw.length < BACKFILL_PAGE) { done = true; break; }
      }
    }
    await setState(platform, { username: st.username, backfill_cursor: cursor, backfill_done: done });
    return { rows, done };
  }

  /* ---------- new games since the last download ---------- */
  async function incremental(platform) {
    const st = await getState(platform);
    if (!st) return [];
    const u = encodeURIComponent(st.username.trim().toLowerCase());
    let rows = [];
    if (platform === 'chesscom') {
      const { archives = [] } = await getJson(`${CC}${u}/games/archives`);
      const since = st.newest_at;
      for (let i = archives.length - 1, n = 0; i >= 0 && n < 3; i--, n++) {
        if (since && monthOf(archives[i]) < isoMonth(since)) break;
        const { games = [] } = await getJson(archives[i]);
        rows = rows.concat(games.map((g) => chesscomRow(g, st.username, true)).filter((r) => r && (!since || (r.ended_at && r.ended_at > since))));
      }
      if (rows.length) { await saveRows(rows); await setState(platform, { username: st.username, newest_at: maxIso(rows, 'ended_at', since) }); }
      return rows;
    }
    const since = st.newest_at ? `&since=${new Date(st.newest_at).getTime() + 1000}` : '';
    const raw = await getNdjson(`${LI}${u}?max=300&moves=true&pgnInJson=true&clocks=true&opening=true${since}`);
    rows = raw.map((g) => lichessRow(g, st.username, true)).filter(Boolean);
    if (rows.length) { await saveRows(rows); await setState(platform, { username: st.username, newest_at: maxIso(rows, 'started_at', st.newest_at) }); }
    return rows;
  }

  return { initial, backfillStep, incremental, getState, setState, saveRows };
}
