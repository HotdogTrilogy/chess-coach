// Game download + save logic, shared by the web app (signed-in user) and the
// background job (service key). `db` is a supabase-js client.
import { chesscomRow, lichessRow, parseNdjson } from './gamerows.js?v=20261212110359';

const CC = 'https://api.chess.com/pub/player/';
const LI = 'https://lichess.org/api/games/user/';
export const FIRST_BATCH = 60;      // games downloaded right after sign-up
const BACKFILL_PAGE = 300;          // Lichess games per history request

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const monthOf = (url) => url.split('/games/')[1]; // "2026/12"
const isoMonth = (iso) => iso.slice(0, 7).replace('-', '/');

export function makeSync({ db, userId, fetchImpl = (...a) => fetch(...a), headers = {}, pause = 0 }) {
  async function request(url, accept, body) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (pause) await sleep(pause);
      let r;
      try { r = await fetchImpl(url, { method: body ? 'POST' : 'GET', body, headers: { ...headers, ...(accept ? { Accept: accept } : {}), ...(body ? { 'Content-Type': 'text/plain' } : {}) } }); }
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
  const getNdjson = async (url, body) => parseNdjson(await (await request(url, 'application/x-ndjson', body)).text());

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
  // Times come back from the database as "…+00:00" and from the sites as "….000Z": compare as times, not text
  const ms = (t) => (t ? new Date(t).getTime() : NaN);
  const maxIso = (rows, key, cur) => {
    let best = cur ? ms(cur) : -Infinity;
    for (const r of rows) if (r[key] && ms(r[key]) > best) best = ms(r[key]);
    return isFinite(best) ? new Date(best).toISOString() : null;
  };

  /* ---------- first download: newest 60 games ---------- */
  async function initial(platform, username) {
    const u = encodeURIComponent(username.trim().toLowerCase());
    if (platform === 'chesscom') {
      const { archives = [] } = await getJson(`${CC}${u}/games/archives`);
      let rows = [], cursor = null, i = archives.length - 1;
      for (; i >= 0 && rows.length < FIRST_BATCH; i--) {
        const { games = [] } = await getJson(archives[i]);
        rows = rows.concat(games.map((g) => chesscomRow(g, username, true)).filter(Boolean));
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
        const month = games.map((g) => chesscomRow(g, st.username, true)).filter(Boolean);
        await saveRows(month);
        rows = rows.concat(month);
        cursor = archives[idx];
      }
      done = idx < 0;
    } else {
      for (let n = 0; n < maxRequests; n++) {
        const until = cursor ? `&until=${Math.floor(Number(cursor)) - 1}` : '';
        const raw = await getNdjson(`${LI}${u}?max=${BACKFILL_PAGE}&moves=true&pgnInJson=true&clocks=true&opening=true${until}`);
        const page = raw.map((g) => lichessRow(g, st.username, true)).filter(Boolean);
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
        if (since && monthOf(archives[i]) < isoMonth(new Date(since).toISOString())) break;
        const { games = [] } = await getJson(archives[i]);
        rows = rows.concat(games.map((g) => chesscomRow(g, st.username, true)).filter((r) => r && (!since || (r.ended_at && ms(r.ended_at) > ms(since)))));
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

  /* ---------- moves for games saved earlier without them ---------- */
  async function missingPgn(platform, limit) {
    const { data, error } = await db.from('games').select('game_id, ended_at, started_at').eq('user_id', userId).eq('platform', platform).is('pgn', null).order('ended_at', { ascending: false, nullsFirst: false }).limit(limit);
    if (error) throw error;
    return data;
  }
  async function updatePgns(platform, found) {
    const stamp = new Date().toISOString(); // bump so other devices pick up the change
    const rows = found.map((r) => ({ ...r, user_id: userId, platform, inserted_at: stamp }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from('games').upsert(rows.slice(i, i + 500), { onConflict: 'user_id,platform,game_id' });
      if (error) throw error;
    }
  }
  // Returns { rows: [{ game_id, pgn, ... }], done }
  async function fillPgnStep(platform, maxRequests = 3) {
    const st = await getState(platform);
    if (!st) return { rows: [], done: true };
    const u = encodeURIComponent(st.username.trim().toLowerCase());
    const missing = await missingPgn(platform, platform === 'lichess' ? 300 * maxRequests : 5000);
    if (!missing.length) return { rows: [], done: true };
    let out = [];
    if (platform === 'chesscom') {
      const need = new Set(missing.map((m) => m.game_id));
      const monthOfRow = (m) => (m.ended_at || m.started_at || '').slice(0, 7);
      const nextMonth = (ym) => { const [y, mo] = ym.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
      const months = [...new Set(missing.map(monthOfRow).filter(Boolean))].slice(0, maxRequests);
      const fetched = new Set();
      const fetchMonth = async (ym) => {
        if (fetched.has(ym)) return; fetched.add(ym);
        const { games = [] } = await getJson(`${CC}${u}/games/${ym.replace('-', '/')}`).catch((e) => (e.notFound ? { games: [] } : Promise.reject(e)));
        for (const r of games.map((g) => chesscomRow(g, st.username, true))) if (r && r.pgn && need.has(r.game_id)) { out.push(r); need.delete(r.game_id); }
      };
      for (const ym of months) {
        await fetchMonth(ym);
        // a game finishing at midnight on the last day can be filed under the next month
        if (missing.some((m) => monthOfRow(m) === ym && need.has(m.game_id))) await fetchMonth(nextMonth(ym));
      }
      // games the site no longer has: mark them so they aren't requested again
      const gone = missing.filter((m) => months.includes(monthOfRow(m)) && need.has(m.game_id));
      if (gone.length) await updatePgns(platform, gone.map((m) => ({ game_id: m.game_id, pgn: '' })));
    } else {
      for (let i = 0; i < missing.length && i / 300 < maxRequests; i += 300) {
        const ids = missing.slice(i, i + 300).map((m) => m.game_id.split('/').pop());
        const raw = await getNdjson('https://lichess.org/api/games/export/_ids?moves=true&pgnInJson=true&clocks=true&opening=true', ids.join(','));
        out = out.concat(raw.map((g) => lichessRow(g, st.username, true)).filter((r) => r && r.pgn));
      }
    }
    if (out.length) await updatePgns(platform, out);
    const left = await missingPgn(platform, 1);
    return { rows: out, done: !left.length };
  }

  return { initial, backfillStep, incremental, fillPgnStep, getState, setState, saveRows };
}
