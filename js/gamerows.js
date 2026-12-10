// Turns Chess.com / Lichess API games into compact database rows.
// Shared by the web app and the background sync job (no browser-only code here).

const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

function tag(pgn, name) {
  const m = pgn && pgn.match(new RegExp('\\[' + name + ' "([^"]*)"\\]'));
  return m ? m[1] : '';
}
function utcFromTags(pgn) {
  const d = tag(pgn, 'UTCDate') || tag(pgn, 'Date'), t = tag(pgn, 'UTCTime') || tag(pgn, 'StartTime');
  if (!d || !t || d.includes('?')) return null;
  const [y, mo, da] = d.split('.').map(Number), [h, mi, s] = t.split(':').map(Number);
  if ([y, mo, da, h, mi].some((x) => isNaN(x))) return null;
  return new Date(Date.UTC(y, mo - 1, da, h, mi, s || 0)).toISOString();
}
function pliesFromPgn(pgn) {
  if (!pgn) return null;
  const body = pgn.replace(/^\[.*\]\s*$/gm, '').replace(/\{[^}]*\}/g, '').replace(/\([^)]*\)/g, '');
  const toks = body.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\$\d+$/.test(t));
  return toks.map((t) => t.replace(/^\d+\.+/, '')).filter(Boolean).length;
}
export function openingFromEcoUrl(url) {
  const slug = decodeURIComponent((url || '').split('/openings/')[1] || '');
  if (!slug) return null;
  const out = [];
  for (const w of slug.split('-')) { if (/^\d/.test(w)) break; out.push(w); }
  return out.join(' ').replace(/\bCaro Kann\b/, 'Caro-Kann') || null;
}

// Chess.com monthly-archive game → row (null if not a standard game of `username`)
export function chesscomRow(g, username, keepPgn = true) {
  if (!g || g.rules !== 'chess' || !g.white || !g.black) return null;
  const me = username.toLowerCase();
  const color = g.white.username?.toLowerCase() === me ? 'w' : g.black.username?.toLowerCase() === me ? 'b' : null;
  if (!color) return null;
  const mine = color === 'w' ? g.white : g.black, opp = color === 'w' ? g.black : g.white;
  const score = mine.result === 'win' ? 1 : DRAW_CODES.has(mine.result) ? 0.5 : 0;
  if (mine.result === 'abandoned' && opp.result === 'abandoned') return null;
  const termination = score === 1 ? opp.result : mine.result; // e.g. timeout, resigned, checkmated, agreed
  return {
    platform: 'chesscom',
    game_id: g.url || g.uuid,
    started_at: utcFromTags(g.pgn),
    ended_at: g.end_time ? new Date(g.end_time * 1000).toISOString() : null,
    time_class: g.time_class || null,
    time_control: g.time_control || null,
    rated: g.rated !== false,
    color, score,
    my_rating: mine.rating ?? null, opp_rating: opp.rating ?? null, opp_name: opp.username || null,
    termination: termination || null,
    opening: openingFromEcoUrl(g.eco || tag(g.pgn, 'ECOUrl')),
    eco: tag(g.pgn, 'ECO') || null,
    plies: pliesFromPgn(g.pgn),
    pgn: keepPgn ? g.pgn : null,
  };
}

const LI_CLASS = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily' };
const LI_TERM = { mate: 'checkmated', resign: 'resigned', outoftime: 'timeout', timeout: 'abandoned', stalemate: 'stalemate', draw: 'agreed', variantEnd: 'other', cheat: 'cheat', unknownFinish: 'other' };

// Lichess NDJSON game → row (null for aborted / non-standard / not the user's game)
export function lichessRow(g, username, keepPgn = true) {
  if (!g || (g.variant && g.variant !== 'standard') || g.status === 'aborted' || g.status === 'noStart' || g.status === 'created' || g.status === 'started') return null;
  const me = username.toLowerCase();
  const w = g.players?.white, b = g.players?.black;
  const color = w?.user?.name?.toLowerCase() === me || w?.user?.id === me ? 'w' : b?.user?.name?.toLowerCase() === me || b?.user?.id === me ? 'b' : null;
  if (!color) return null;
  const mine = color === 'w' ? w : b, opp = color === 'w' ? b : w;
  const won = g.winner ? (g.winner === 'white') === (color === 'w') : null;
  const score = g.winner ? (won ? 1 : 0) : 0.5;
  const tc = g.clock ? `${g.clock.initial}+${g.clock.increment}` : (g.daysPerTurn ? `1/${g.daysPerTurn * 86400}` : null);
  return {
    platform: 'lichess',
    game_id: 'https://lichess.org/' + g.id,
    started_at: g.createdAt ? new Date(g.createdAt).toISOString() : null,
    ended_at: g.lastMoveAt ? new Date(g.lastMoveAt).toISOString() : null,
    time_class: LI_CLASS[g.speed] || g.speed || null,
    time_control: tc,
    rated: !!g.rated,
    color, score,
    my_rating: mine.rating ?? null, opp_rating: opp.rating ?? null,
    opp_name: opp.user?.name || (opp.aiLevel ? `Stockfish level ${opp.aiLevel}` : null),
    termination: LI_TERM[g.status] || g.status || null,
    opening: g.opening?.name || null,
    eco: g.opening?.eco || null,
    plies: g.moves ? g.moves.split(' ').filter(Boolean).length : null,
    pgn: keepPgn && g.pgn ? g.pgn : null,
  };
}

export function parseNdjson(text) {
  return text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
}
