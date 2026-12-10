// Fetching games directly from Chess.com / Lichess. On hosts that block outside requests
// (like a claude.ai artifact) these throw, and the app falls back to file upload.

const CC_CLASS = { bullet: ['bullet'], blitz: ['blitz'], rapid: ['rapid'], slow: ['daily'], all: null };
const LI_PERF = { bullet: 'bullet,ultraBullet', blitz: 'blitz', rapid: 'rapid', slow: 'classical,correspondence', all: 'ultraBullet,bullet,blitz,rapid,classical,correspondence' };

export class HttpError extends Error { constructor(status) { super('HTTP ' + status); this.status = status; } }
async function getJson(url, tries = 3) {
  let r;
  for (let k = 0; k < tries; k++) {
    try { r = await fetch(url); if (r.status !== 429) break; } catch (e) { if (k === tries - 1) throw e; }
    await new Promise((res) => setTimeout(res, 1200 * (k + 1)));
  }
  if (r.status === 404) throw Object.assign(new Error('User not found'), { notFound: true });
  if (!r.ok) throw new HttpError(r.status);
  return r.json();
}

// Returns { pgn: newest `max` games (full, for engine analysis), history: up to `historyMax` games (for habits) }
export async function fetchChessCom(user, max, cls, onStatus, historyMax = max) {
  const u = encodeURIComponent(user.trim().toLowerCase());
  const { archives } = await getJson(`https://api.chess.com/pub/player/${u}/games/archives`);
  const pgns = [];
  const allowed = CC_CLASS[cls] || null;
  const want = Math.max(max, historyMax);
  for (let i = archives.length - 1; i >= 0 && i >= archives.length - 24 && pgns.length < want; i--) {
    onStatus && onStatus(`Downloading ${archives[i].split('/').slice(-2).join('-')} (${pgns.length} games so far)…`);
    let games;
    try { ({ games } = await getJson(archives[i])); }
    catch (e) { if (pgns.length >= max) break; throw e; } // older months are only for habits: keep what we have
    for (const g of games.slice().reverse()) {
      if (g.rules !== 'chess' || !g.pgn) continue;
      if (allowed && !allowed.includes(g.time_class)) continue;
      pgns.push(g.pgn);
      if (pgns.length >= want) break;
    }
  }
  return { pgn: pgns.slice(0, max).join('\n\n'), history: pgns.join('\n\n') };
}

async function lichessPgn(url) {
  const r = await fetch(url, { headers: { Accept: 'application/x-chess-pgn' } });
  if (r.status === 404) throw Object.assign(new Error('User not found'), { notFound: true });
  if (!r.ok) throw new HttpError(r.status);
  return r.text();
}
export async function fetchLichess(user, max, cls, onStatus, historyMax = max) {
  onStatus && onStatus('Downloading from Lichess…');
  const u = encodeURIComponent(user.trim());
  const perf = LI_PERF[cls] || LI_PERF.all;
  const pgn = await lichessPgn(`https://lichess.org/api/games/user/${u}?max=${max}&opening=true&clocks=true&perfType=${perf}`);
  let history = pgn;
  if (historyMax > max) {
    onStatus && onStatus('Downloading your game history…');
    // Headers only: fast even for hundreds of games
    try { history = await lichessPgn(`https://lichess.org/api/games/user/${u}?max=${historyMax}&moves=false&tags=true&perfType=${perf}`); }
    catch (e) { console.warn('History download failed; using recent games only', e); }
  }
  return { pgn, history };
}

export function downloadLinks(platform, user, max, cls) {
  const u = encodeURIComponent((user || '').trim().toLowerCase());
  if (!u) return [];
  if (platform === 'lichess') {
    return [{ label: `Your last ${max} Lichess games`, url: `https://lichess.org/api/games/user/${u}?max=${max}&opening=true&clocks=true&perfType=${LI_PERF[cls] || LI_PERF.all}` }];
  }
  const now = new Date();
  const links = [];
  for (let k = 0; k < 3; k++) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0');
    links.push({ label: d.toLocaleString('en', { month: 'long', year: 'numeric' }), url: `https://api.chess.com/pub/player/${u}/games/${y}/${m}/pgn` });
  }
  return links;
}
