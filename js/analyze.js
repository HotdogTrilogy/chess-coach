// Core analysis: PGN parsing, engine pool, mistake classification, weakness + opening reports.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';

export const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/* ---------------- Engine ---------------- */

export class Engine {
  constructor(url) {
    if (/^https?:/.test(url)) {
      // Load the engine script from the CDN inside a same-origin blob worker.
      const src = `importScripts(${JSON.stringify(url)});`;
      this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    } else {
      this.worker = new Worker(url); // engine shipped next to the page (hosted version)
    }
    this.handlers = [];
    this.failed = null;
    this.worker.onerror = (e) => {
      this.failed = new Error('Engine worker error: ' + (e.message || 'failed to load'));
      for (const h of [...this.handlers]) h('__error__');
    };
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : String(e.data);
      for (const h of [...this.handlers]) h(line);
    };
  }
  send(cmd) { this.worker.postMessage(cmd); }
  waitFor(prefix, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { off(); reject(new Error('Engine timeout')); }, timeout);
      const h = (line) => {
        if (line === '__error__') { clearTimeout(t); off(); reject(this.failed); return; }
        if (line.startsWith(prefix)) { clearTimeout(t); off(); resolve(line); }
      };
      const off = () => { this.handlers = this.handlers.filter((x) => x !== h); };
      this.handlers.push(h);
    });
  }
  async init() {
    const ok = this.waitFor('uciok', 60000);
    this.send('uci');
    await ok;
    this.send('setoption name Hash value 16');
    const rdy = this.waitFor('readyok', 60000);
    this.send('isready');
    await rdy;
  }
  // Returns score from WHITE's point of view: {cp} or {mate}, plus best move + pv (UCI).
  analyse(fen, movetime = 200) {
    return new Promise((resolve) => {
      let last = null;
      const whiteToMove = fen.split(' ')[1] === 'w';
      const h = (line) => {
        if (line.startsWith('info') && line.includes(' pv ') && !line.includes('multipv 2')) {
          const m = line.match(/score (cp|mate) (-?\d+)/);
          const pv = line.split(' pv ')[1].trim().split(/\s+/);
          if (m) last = { type: m[1], val: parseInt(m[2], 10), pv };
        } else if (line.startsWith('bestmove')) {
          this.handlers = this.handlers.filter((x) => x !== h);
          const best = line.split(/\s+/)[1];
          let res = { cp: 0, best: null, pv: [] };
          if (last) {
            const sign = whiteToMove ? 1 : -1;
            res = last.type === 'cp' ? { cp: last.val * sign } : { mate: last.val * sign };
            res.pv = last.pv;
          }
          res.best = best && best !== '(none)' ? best : (res.pv[0] || null);
          resolve(res);
        }
      };
      this.handlers.push(h);
      this.send('position fen ' + fen);
      this.send('go movetime ' + movetime);
    });
  }
  // Top n moves with scores (WHITE's point of view): [{ move, cp|mate, pv }], best first.
  analyseMulti(fen, movetime = 400, n = 8) {
    return new Promise((resolve) => {
      const lines = new Map();
      const whiteToMove = fen.split(' ')[1] === 'w';
      const sign = whiteToMove ? 1 : -1;
      const h = (line) => {
        if (line.startsWith('info') && line.includes(' pv ')) {
          const k = parseInt((line.match(/multipv (\d+)/) || [0, 1])[1], 10);
          const m = line.match(/score (cp|mate) (-?\d+)/);
          if (!m || / (upper|lower)bound/.test(line)) return;
          const pv = line.split(' pv ')[1].trim().split(/\s+/);
          lines.set(k, m[1] === 'cp' ? { move: pv[0], cp: parseInt(m[2], 10) * sign, pv } : { move: pv[0], mate: parseInt(m[2], 10) * sign, pv });
        } else if (line.startsWith('bestmove')) {
          this.handlers = this.handlers.filter((x) => x !== h);
          this.send('setoption name MultiPV value 1');
          resolve([...lines.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]));
        }
      };
      this.handlers.push(h);
      this.send('setoption name MultiPV value ' + n);
      this.send('position fen ' + fen);
      this.send('go movetime ' + movetime);
    });
  }
  // Live search: calls onInfo(list, depth) as the engine goes deeper; resolves { list, depth } at bestmove (call stop() to end early)
  analyseLive(fen, n, onInfo, { depth = 24, movetime = 10000 } = {}) {
    return new Promise((resolve) => {
      const lines = new Map();
      const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
      let top = 0;
      const snap = () => [...lines.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      const h = (line) => {
        if (line === '__error__') { this.handlers = this.handlers.filter((x) => x !== h); resolve({ list: snap(), depth: top }); return; }
        if (line.startsWith('info') && line.includes(' pv ')) {
          const k = parseInt((line.match(/multipv (\d+)/) || [0, 1])[1], 10);
          const m = line.match(/score (cp|mate) (-?\d+)/), d = parseInt((line.match(/ depth (\d+)/) || [0, 0])[1], 10);
          if (!m || / (upper|lower)bound/.test(line)) return;
          const pv = line.split(' pv ')[1].trim().split(/\s+/);
          lines.set(k, m[1] === 'cp' ? { move: pv[0], cp: parseInt(m[2], 10) * sign, pv, depth: d } : { move: pv[0], mate: parseInt(m[2], 10) * sign, pv, depth: d });
          if (k === 1) top = Math.max(top, d);
          onInfo(snap(), top);
        } else if (line.startsWith('bestmove')) {
          this.handlers = this.handlers.filter((x) => x !== h);
          this.send('setoption name MultiPV value 1');
          resolve({ list: snap(), depth: top });
        }
      };
      this.handlers.push(h);
      this.send('setoption name MultiPV value ' + n);
      this.send('position fen ' + fen);
      this.send(`go depth ${depth} movetime ${movetime}`);
    });
  }
  stop() { this.send('stop'); }
  terminate() { try { this.worker.terminate(); } catch (e) { /* ignore */ } }
}

export class EnginePool {
  constructor(url, size) { this.url = url; this.size = size; this.engines = []; this.free = []; this.waiters = []; }
  async init(timeout = 20000) {
    // Start the first engine alone so a broken engine fails fast, then the rest in parallel.
    const start = async () => {
      const e = new Engine(this.url);
      try {
        await Promise.race([e.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('Engine start timeout')), timeout))]);
      } catch (err) { e.terminate(); throw err; }
      return e;
    };
    const first = await start();
    const rest = await Promise.all(Array.from({ length: this.size - 1 }, () => start().catch(() => null)));
    for (const e of [first, ...rest]) if (e) { this.engines.push(e); this.free.push(e); }
  }
  acquire() {
    if (this.free.length) return Promise.resolve(this.free.pop());
    return new Promise((r) => this.waiters.push(r));
  }
  release(e) { const w = this.waiters.shift(); if (w) w(e); else this.free.push(e); }
  async analyse(fen, movetime) {
    const e = await this.acquire();
    try { return await e.analyse(fen, movetime); } finally { this.release(e); }
  }
  terminate() { this.engines.forEach((e) => e.terminate()); }
}

/* ---------------- Win % / accuracy ---------------- */

export function winPctWhite(ev) {
  if (ev.mate !== undefined && ev.mate !== null) return ev.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, ev.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export function moveAccuracy(before, after) {
  const d = Math.max(0, before - after);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669));
}
export function classify(loss) {
  if (loss >= 15) return 'blunder';
  if (loss >= 10) return 'mistake';
  if (loss >= 5) return 'inaccuracy';
  return 'ok';
}

/* ---------------- PGN parsing ---------------- */

export function splitPgns(text) {
  const t = text.replace(/\r\n/g, '\n').trim();
  if (!t) return [];
  const parts = t.split(/\n\s*\n(?=\[Event )/);
  return parts.map((p) => p.trim()).filter((p) => p.includes('['));
}

function parseTimeControl(tc) {
  if (!tc || tc === '-' || tc === '?') return { base: null, inc: 0, cls: 'daily' };
  if (tc.includes('/')) return { base: null, inc: 0, cls: 'daily' };
  const [b, i] = tc.split('+').map((x) => parseInt(x, 10));
  const base = isNaN(b) ? null : b; const inc = isNaN(i) ? 0 : i;
  if (base === null) return { base, inc, cls: 'daily' };
  const est = base + 40 * inc;
  const cls = est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
  return { base, inc, cls };
}

function parseClock(comment) {
  const m = comment && comment.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

function openingFromHeaders(h, sans) {
  if (h.Opening && h.Opening !== '?') return h.Opening;
  if (h.ECOUrl) {
    const slug = decodeURIComponent(h.ECOUrl.split('/openings/')[1] || '');
    if (slug) {
      const words = slug.split('-');
      const out = [];
      for (const w of words) { if (/^\d/.test(w)) break; out.push(w); }
      // chess.com uses "Caro-Kann" style names too; rebuild with spaces
      let name = out.join(' ').replace(/\bCaro Kann\b/, 'Caro-Kann').replace(/\bRuy Lopez\b/, 'Ruy Lopez');
      if (name) return name;
    }
  }
  const first = [];
  for (let i = 0; i < Math.min(4, sans.length); i++) first.push((i % 2 === 0 ? (i / 2 + 1) + '.' : '') + sans[i]);
  return (h.ECO ? h.ECO + ' ' : '') + first.join(' ');
}

const FAMILY_WORDS = /^(.*?\b(Defense|Defence|Opening|Game|Gambit|Attack|System|Variation|Countergambit))\b/;
export function openingFamily(name) {
  if (!name) return 'Unknown';
  if (name.includes(':')) return name.split(':')[0].trim();
  const m = name.match(FAMILY_WORDS);
  return m ? m[1] : name;
}

function quickTag(pgn, tag) { return (pgn.match(new RegExp('\\[' + tag + ' "([^"]*)"\\]')) || [])[1] || ''; }
function classOk(cls, tc) {
  if (!cls || cls === 'all') return true;
  const c = parseTimeControl(tc).cls;
  return cls === 'slow' ? (c === 'classical' || c === 'daily') : c === cls;
}
// PGN strings of `names`' standard games with moves in time control `cls` (fast: no full parse)
export function candidatePgns(text, names, cls) {
  const set = new Set([].concat(names).map((n) => (n || '').trim().toLowerCase()).filter(Boolean));
  return splitPgns(text).filter((pgn) =>
    (!set.size || set.has(quickTag(pgn, 'White').toLowerCase()) || set.has(quickTag(pgn, 'Black').toLowerCase()))
    && classOk(cls, quickTag(pgn, 'TimeControl')) && /\n\s*\n\s*1\./.test(pgn)
    && !(quickTag(pgn, 'Variant') && !/standard|from position/i.test(quickTag(pgn, 'Variant'))));
}
export function pgnKey(pgn) {
  const l = quickTag(pgn, 'Link'), site = quickTag(pgn, 'Site');
  return l && l.startsWith('http') ? l : (site.startsWith('http') ? site : null);
}
// opts.limit: stop after this many of the user's games; opts.cls: time-control filter (checked before the slow full parse)
export function parseGames(text, username, opts = {}) {
  const games = [];
  const errors = [];
  // username may be one name or a list (e.g. Chess.com and Lichess names for one account)
  const names = new Set((Array.isArray(username) ? username : [username]).map((n) => (n || '').trim().toLowerCase()).filter(Boolean));
  for (const pgn of splitPgns(text)) {
    if (names.size && !names.has(quickTag(pgn, 'White').toLowerCase()) && !names.has(quickTag(pgn, 'Black').toLowerCase())) continue;
    if (!classOk(opts.cls, quickTag(pgn, 'TimeControl'))) continue;
    if (!/\n\s*\n\s*1\./.test(pgn)) continue; // headers only (no moves): history-only game
    if (opts.limit && games.length >= opts.limit) break;
    try {
      const c = new Chess();
      c.loadPgn(pgn);
      const h = c.getHeaders();
      if ((h.SetUp === '1' || h.FEN) && h.FEN && !h.FEN.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) continue;
      if (h.Variant && !/standard|from position/i.test(h.Variant)) continue;
      const moves = c.history({ verbose: true });
      if (moves.length < 6) continue;
      const comments = c.getComments();
      const clockByFen = new Map();
      for (const cm of comments) { const s = parseClock(cm.comment); if (s !== null) clockByFen.set(cm.fen, s); }
      const plies = moves.map((m) => ({
        san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to,
        color: m.color, before: m.before, after: m.after, piece: m.piece, captured: m.captured,
        clock: clockByFen.has(m.after) ? clockByFen.get(m.after) : null,
      }));
      games.push({
        headers: h, plies, tc: parseTimeControl(h.TimeControl),
        white: h.White || '?', black: h.Black || '?', result: h.Result || '*',
        opening: openingFromHeaders(h, plies.map((p) => p.san)),
        link: (h.Link && h.Link.startsWith('http')) ? h.Link : ((h.Site && h.Site.startsWith('http')) ? h.Site : null),
        date: (h.UTCDate || h.Date || '').replace(/\./g, '-'),
        whiteElo: h.WhiteElo, blackElo: h.BlackElo,
      });
    } catch (e) { errors.push(e.message); }
  }
  // Decide which side is the user
  if (!names.size) {
    const counts = {};
    for (const g of games) for (const n of [g.white, g.black]) counts[n.toLowerCase()] = (counts[n.toLowerCase()] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (top) names.add(top);
  }
  const mine = [];
  let display = [...names][0] || '';
  for (const g of games) {
    if (names.has(g.white.toLowerCase())) { g.userColor = 'w'; display = g.white; }
    else if (names.has(g.black.toLowerCase())) { g.userColor = 'b'; display = g.black; }
    else continue;
    g.opponent = g.userColor === 'w' ? g.black : g.white;
    g.userElo = g.userColor === 'w' ? g.whiteElo : g.blackElo;
    g.oppElo = g.userColor === 'w' ? g.blackElo : g.whiteElo;
    g.outcome = g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0' ? (g.userColor === 'w' ? 'win' : 'loss') : (g.result === '0-1' ? (g.userColor === 'b' ? 'win' : 'loss') : 'unknown'));
    mine.push(g);
  }
  return { games: mine, total: games.length, errors, user: display };
}

export function filterByClass(games, cls) {
  if (!cls || cls === 'all') return games;
  if (cls === 'slow') return games.filter((g) => g.tc.cls === 'classical' || g.tc.cls === 'daily');
  return games.filter((g) => g.tc.cls === cls);
}

/* ---------------- Board helpers ---------------- */

function pieceCounts(fen) {
  const board = fen.split(' ')[0];
  const c = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of board) {
    const l = ch.toLowerCase();
    if ('pnbrq'.includes(l)) c[ch === l ? 'b' : 'w'][l]++;
  }
  return c;
}
export function phaseOf(fen, plyIndex) {
  const c = pieceCounts(fen);
  const nonPawn = ['w', 'b'].reduce((s, k) => s + c[k].n * 3 + c[k].b * 3 + c[k].r * 5 + c[k].q * 9, 0);
  if (nonPawn <= 26) return 'endgame';
  if (plyIndex < 24) return 'opening';
  return 'middlegame';
}
function endgameTheme(fen) {
  const c = pieceCounts(fen);
  const s = { n: c.w.n + c.b.n, b: c.w.b + c.b.b, r: c.w.r + c.b.r, q: c.w.q + c.b.q };
  if (!s.n && !s.b && !s.r && !s.q) return 'pawnEndgame';
  if (s.r && !s.n && !s.b && !s.q) return 'rookEndgame';
  if (s.q && !s.n && !s.b && !s.r) return 'queenEndgame';
  if (s.n && !s.b && !s.r && !s.q) return 'knightEndgame';
  if (s.b && !s.n && !s.r && !s.q) return 'bishopEndgame';
  if (s.q && s.r && !s.n && !s.b) return 'queenRookEndgame';
  return 'endgame';
}

function uciToMove(chess, uci) {
  if (!uci) return null;
  try { return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }); } catch (e) { return null; }
}
export function uciToSan(fen, uci) {
  const c = new Chess(fen);
  const m = uciToMove(c, uci);
  return m ? m.san : uci;
}
export function pvToSan(fen, pv, max = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) { const m = uciToMove(c, u); if (!m) break; out.push(m.san); }
  return out;
}

// Squares/pieces the piece on `sq` attacks (as color `col`) in position fen.
function forkTargets(fenAfter, sq, col) {
  const parts = fenAfter.split(' ');
  parts[1] = col; parts[3] = '-';
  let c;
  try { c = new Chess(parts.join(' '), { skipValidation: true }); } catch (e) { return []; }
  const me = c.get(sq);
  if (!me || me.type === 'k') return [];
  const myVal = VALUES[me.type];
  const targets = [];
  const opp = col === 'w' ? 'b' : 'w';
  // King under attack by this piece?
  const ks = c.findPiece({ type: 'k', color: opp })[0];
  if (ks && c.attackers(ks, col).includes(sq)) targets.push({ sq: ks, type: 'k' });
  for (const s of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].flatMap((f) => [1, 2, 3, 4, 5, 6, 7, 8].map((r) => f + r))) {
    const p = c.get(s);
    if (!p || p.color !== opp || p.type === 'k') continue;
    if (!c.attackers(s, col).includes(sq)) continue;
    const defended = c.attackers(s, opp).length > 0;
    if (VALUES[p.type] > myVal || (!defended && VALUES[p.type] >= 3)) targets.push({ sq: s, type: p.type });
  }
  return targets;
}

function isBackRankMate(fen, pv, matedColor) {
  const c = new Chess(fen);
  let last = null;
  for (const u of pv) { last = uciToMove(c, u); if (!last) return false; if (c.isCheckmate()) break; }
  if (!c.isCheckmate() || !last) return false;
  const ks = c.findPiece({ type: 'k', color: matedColor })[0];
  const backRank = matedColor === 'w' ? '1' : '8';
  return ks && ks[1] === backRank && (last.piece === 'r' || last.piece === 'q') && last.to[1] === backRank;
}

/* ---------------- Game analysis ---------------- */

async function evalPosition(pool, fen, movetime) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { mate: c.turn() === 'w' ? -1 : 1, best: null, pv: [], terminal: true };
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) return { cp: 0, best: null, pv: [], terminal: true };
  return pool.analyse(fen, movetime);
}

// `cached`: engine results saved from an earlier run (skips the engine entirely)
export async function analyseGame(game, pool, movetime, shouldStop, cached = null) {
  const fens = [game.plies[0].before, ...game.plies.map((p) => p.after)];
  const evals = cached || await Promise.all(fens.map((f) => (shouldStop() ? Promise.resolve(null) : evalPosition(pool, f, movetime))));
  if (evals.some((e) => e === null)) return null;
  game.rawEvals = evals;
  const moves = [];
  const initialBase = game.tc.base;
  const lastClock = { w: initialBase, b: initialBase };
  game.plies.forEach((p, i) => {
    const opp = p.color === 'w' ? 'b' : 'w';
    const clockBefore = lastClock[p.color], oppClock = lastClock[opp];
    const before = evals[i], after = evals[i + 1];
    const wb = winPctWhite(before), wa = winPctWhite(after);
    const userPov = (x) => (p.color === 'w' ? x : 100 - x);
    const rec = { i, san: p.san, color: p.color, wpBefore: userPov(wb), wpAfter: userPov(wa) };
    rec.loss = Math.max(0, rec.wpBefore - rec.wpAfter);
    rec.acc = moveAccuracy(rec.wpBefore, rec.wpAfter);
    rec.cls = classify(rec.loss);
    rec.phase = phaseOf(p.before, i);
    rec.best = before.best; rec.pv = before.pv || [];
    rec.reply = after.best; rec.replyPv = after.pv || [];
    rec.evBefore = before; rec.evAfter = after;
    if (p.clock !== null && p.clock !== undefined) {
      rec.clock = p.clock;
      const lowLimit = initialBase ? Math.max(15, initialBase * 0.1) : 30;
      rec.lowTime = initialBase ? p.clock < lowLimit : false;
      if (clockBefore !== null && clockBefore !== undefined) {
        rec.clockBefore = clockBefore;
        rec.spent = Math.max(0, clockBefore - p.clock + (game.tc.inc || 0));
      }
      if (oppClock !== null && oppClock !== undefined) rec.oppClock = oppClock;
      lastClock[p.color] = p.clock;
    }
    if (rec.best && rec.best === p.uci) { rec.loss = 0; rec.cls = 'ok'; rec.acc = 100; }
    moves.push(rec);
  });
  const userMoves = moves.filter((m) => m.color === game.userColor);
  for (const m of userMoves) if (m.cls === 'mistake' || m.cls === 'blunder' || (m.cls === 'inaccuracy' && m.phase === 'opening')) tagMistake(game, m);
  game.moves = moves;
  game.userMoves = userMoves;
  game.accuracy = userMoves.length ? userMoves.reduce((s, m) => s + m.acc, 0) / userMoves.length : null;
  game.counts = { blunder: 0, mistake: 0, inaccuracy: 0 };
  userMoves.forEach((m) => { if (game.counts[m.cls] !== undefined) game.counts[m.cls]++; });
  // eval leaving the opening (after ply 20, from user POV)
  const k = Math.min(20, game.plies.length);
  game.wpOutOfOpening = game.userColor === 'w' ? winPctWhite(evals[k]) : 100 - winPctWhite(evals[k]);
  return game;
}

// Clock situation for a puzzle, and whether it likely mattered
function clockNote(g, m) {
  if (m.clockBefore === undefined || !g.tc.base) return null;
  const base = g.tc.base, inc = g.tc.inc || 0;
  const left = m.clockBefore, spent = m.spent;
  const low = left < Math.max(15, base * 0.1);
  const rushed = !low && spent !== undefined && spent <= 3 && left >= Math.max(60, base * 0.25) && base >= 180;
  return { left, spent, opp: m.oppClock ?? null, base, inc, low, rushed, tc: `${Math.round(base / 60) || base + 's'}+${inc}` };
}

export const TAGS = {
  missedMate: { label: 'Missed checkmate', theme: 'mate', tip: 'You had a forced mate and missed it. Every move, scan checks first — forcing moves are where mates hide.' },
  allowedMate: { label: 'Walked into a mating attack', theme: 'defensiveMove', tip: 'You allowed a forced mate. Before moving, ask: "What are all of my opponent\'s checks after this move?"' },
  backRank: { label: 'Back-rank weakness', theme: 'backRankMate', tip: 'Your king got trapped on the back rank. Make "luft" (a pawn move like h3/h6) when heavy pieces are still on, and keep a rook home.' },
  hanging: { label: 'Left a piece hanging', theme: 'hangingPiece', tip: 'Your move left material undefended or loose. Do a blunder check before every move: what does this move stop defending, and which of their captures now work?' },
  allowedFork: { label: 'Walked into a fork', theme: 'fork', tip: 'You let one enemy piece attack two of yours. Watch for knight jumps and queen checks that hit your king plus a loose piece.' },
  missedFork: { label: 'Missed a fork', theme: 'fork', tip: 'You had a move hitting two targets at once. Look for loose (undefended) pieces and the king — those are fork targets.' },
  missedWin: { label: 'Missed free material', theme: 'hangingPiece', tip: 'Your opponent left something en prise and you did not take it. Each move, list every capture available to you and check if it simply wins material.' },
  promotion: { label: 'Passed-pawn / promotion miss', theme: 'promotion', tip: 'A pawn race or promotion decided things. Count tempi in pawn races and push passed pawns when it is safe.' },
  missedTactic: { label: 'Missed a tactic', theme: 'middlegame', tip: 'There was a forcing sequence (a check or capture) that won. Practice "checks, captures, threats" before choosing a quiet move.' },
  quiet: { label: 'Positional / planning error', theme: 'quietMove', tip: 'No tactic — just a weaker plan. Ask what your worst piece is and how to improve it, and which pawn breaks the position calls for.' },
  openingSlip: { label: 'Opening slip', theme: 'opening', tip: 'You drifted from good opening play early. The Openings tab shows the exact positions and the better moves.' },
  endgameError: { label: 'Endgame technique', theme: 'endgame', tip: 'Your endgames are leaking points. Activate your king early and learn the key positions for your most common endgame type.' },
};

function tagMistake(game, m) {
  const p = game.plies[m.i];
  const tags = [];
  const before = m.evBefore, after = m.evAfter;
  const userIsWhite = game.userColor === 'w';
  const userMateBefore = before.mate !== undefined && (userIsWhite ? before.mate > 0 : before.mate < 0);
  const userMateAfter = after.mate !== undefined && (userIsWhite ? after.mate > 0 : after.mate < 0);
  const oppMateAfter = after.mate !== undefined && (userIsWhite ? after.mate < 0 : after.mate > 0);
  const oppMateBefore = before.mate !== undefined && (userIsWhite ? before.mate < 0 : before.mate > 0);
  m.bestSan = m.best ? uciToSan(p.before, m.best) : null;
  m.replySan = m.reply ? uciToSan(p.after, m.reply) : null;
  m.pvSan = pvToSan(p.before, m.pv, 6);

  if (m.cls === 'inaccuracy') { tags.push('openingSlip'); m.tags = tags; m.primary = 'openingSlip'; return; }

  if (userMateBefore && !userMateAfter) { tags.push('missedMate'); m.mateIn = Math.abs(before.mate); }
  if (oppMateAfter && !oppMateBefore) {
    if (isBackRankMate(p.after, m.replyPv, game.userColor)) tags.push('backRank'); else tags.push('allowedMate');
  }
  // Opponent's refutation
  if (m.reply) {
    const c = new Chess(p.after);
    const r = uciToMove(c, m.reply);
    if (r) {
      if (r.captured && VALUES[r.captured] >= 3 && !tags.length) tags.push('hanging');
      const ft = forkTargets(c.fen(), r.to, r.color);
      if (ft.length >= 2 && !tags.includes('hanging')) tags.push('allowedFork');
      if (r.promotion) tags.push('promotion');
    }
  }
  // User's missed best move
  if (m.best && !tags.includes('missedMate')) {
    const c = new Chess(p.before);
    const b = uciToMove(c, m.best);
    if (b) {
      const ft = forkTargets(c.fen(), b.to, b.color);
      if (ft.length >= 2) tags.push('missedFork');
      else if (b.captured && VALUES[b.captured] >= 3 && !p.captured) tags.push('missedWin');
      else if (b.promotion) tags.push('promotion');
      else if ((b.captured || b.san.includes('+')) && !tags.length) tags.push('missedTactic');
    }
  }
  if (m.phase === 'endgame') m.endTheme = endgameTheme(p.before);
  if (!tags.length) tags.push(m.phase === 'endgame' ? 'endgameError' : m.phase === 'opening' ? 'openingSlip' : 'quiet');
  m.primary = tags[0];
  m.tags = [m.primary];
}

/* ---------------- Report ---------------- */


/* ---------------- Clock habits: where your time goes ---------------- */
export function clockStats(done) {
  const byCls = {};
  for (const g of done) {
    if (!g.tc || !g.tc.base || !g.userMoves || g.tc.cls === 'daily') continue;
    const um = g.userMoves.filter((m) => m.spent !== undefined);
    if (um.length < 8) continue;
    (byCls[g.tc.cls] = byCls[g.tc.cls] || []).push({ g, um });
  }
  const cls = Object.keys(byCls).sort((a, b) => byCls[b].length - byCls[a].length)[0];
  if (!cls || byCls[cls].length < 8) return null;
  const list = byCls[cls];
  const phase = { opening: [0, 0], middlegame: [0, 0], endgame: [0, 0] };
  let used15 = [], lowGames = 0, lowScore = 0, mistakes = 0, rushedMistakes = 0, lowMistakes = 0, fastMoves = 0, fastBad = 0, slowMoves = 0, slowBad = 0;
  for (const { g, um } of list) {
    const base = g.tc.base;
    for (const m of um) {
      if (phase[m.phase]) { phase[m.phase][0] += m.spent; phase[m.phase][1]++; }
      const bad = m.cls === 'mistake' || m.cls === 'blunder';
      const plenty = m.clockBefore !== undefined && m.clockBefore >= Math.max(60, base * 0.25);
      if (plenty && m.spent <= 3) { fastMoves++; if (bad) fastBad++; }
      if (plenty && m.spent > 3) { slowMoves++; if (bad) slowBad++; }
      if (bad) { mistakes++; if (m.lowTime) lowMistakes++; else if (plenty && m.spent <= 3) rushedMistakes++; }
    }
    const at15 = um.find((m) => Math.floor(m.i / 2) + 1 >= 15);
    if (at15 && at15.clockBefore !== undefined) used15.push(Math.max(0, Math.min(1, 1 - (at15.clockBefore - (g.tc.inc || 0) * 14) / base)));
    if (um.some((m) => m.lowTime)) { lowGames++; lowScore += g.outcome === 'win' ? 1 : g.outcome === 'draw' ? 0.5 : 0; }
  }
  const avg = (a) => (a[1] ? a[0] / a[1] : null);
  return {
    cls, games: list.length, base: list[0].g.tc.base,
    secPerMove: { opening: avg(phase.opening), middlegame: avg(phase.middlegame), endgame: avg(phase.endgame) },
    usedBy15: used15.length ? used15.reduce((a, b) => a + b, 0) / used15.length : null, used15n: used15.length,
    lowGames, lowShare: lowGames / list.length, lowScore: lowGames ? lowScore / lowGames : null,
    mistakes, lowMistakes, rushedMistakes,
    fastBadRate: fastMoves ? fastBad / fastMoves : null, slowBadRate: slowMoves ? slowBad / slowMoves : null, fastMoves,
  };
}

/* ---------------- Tilt: how well you play after losses and late in a sitting ---------------- */
function gameTime(date, time) {
  if (!date || !time || date.includes('?')) return null;
  const [y, mo, d] = date.split('.').map(Number), [hh, mm, ss] = time.split(':').map(Number);
  if ([y, mo, d, hh, mm].some((x) => isNaN(x))) return null;
  return Date.UTC(y, mo - 1, d, hh, mm, ss || 0);
}
export function tiltStats(games) {
  const timed = games.filter((g) => g.headers && g.outcome && g.outcome !== 'unknown').map((g) => {
    const h = g.headers;
    return { g, start: gameTime(h.UTCDate || h.Date, h.UTCTime || h.StartTime), end: gameTime(h.EndDate, h.EndTime) };
  }).filter((x) => x.start !== null && !(x.g.tc && x.g.tc.cls === 'daily')).sort((a, b) => a.start - b.start);
  const SITTING_GAP = 45 * 60000;
  let prev = null, idx = 0, lossRun = 0;
  const rows = [];
  for (const x of timed) {
    const sameSitting = prev && (x.start - (prev.end || prev.start)) < SITTING_GAP && (x.start - prev.start) < SITTING_GAP + 90 * 60000;
    if (!sameSitting) { idx = 0; lossRun = 0; }
    idx++;
    if (x.g.moves && x.g.accuracy !== null && x.g.accuracy !== undefined) rows.push({ after: lossRun >= 2 ? 'after2' : lossRun === 1 ? 'after1' : 'fresh', late: idx >= 4, acc: x.g.accuracy, bl: x.g.counts ? x.g.counts.blunder : 0, score: x.g.outcome === 'win' ? 1 : x.g.outcome === 'draw' ? 0.5 : 0 });
    lossRun = x.g.outcome === 'loss' ? lossRun + 1 : 0;
    prev = x;
  }
  const agg = (list) => list.length ? { n: list.length, acc: list.reduce((a, r) => a + r.acc, 0) / list.length, blunders: list.reduce((a, r) => a + r.bl, 0) / list.length, score: list.reduce((a, r) => a + r.score, 0) / list.length } : { n: 0 };
  return {
    fresh: agg(rows.filter((r) => r.after === 'fresh')),
    after1: agg(rows.filter((r) => r.after === 'after1')),
    after2: agg(rows.filter((r) => r.after === 'after2')),
    early: agg(rows.filter((r) => !r.late)),
    late: agg(rows.filter((r) => r.late)),
    total: rows.length,
  };
}

// One puzzle per idea: the same position from several games (a repeat opening slip) becomes one puzzle,
// and missing the same move again a turn later in the same game folds into the bigger miss.
// alt keeps every merged version's progress key, so anything you already solved stays solved.
const posOf = (fen) => fen.split(' ').slice(0, 4).join(' ');
const altKey = (p) => posOf(p.fen) + '|' + (p.playedUci || p.played || '');
function dedupePuzzles(list) {
  const merge = (keep, drop) => ({ ...keep, times: (keep.times || 1) + (drop.times || 1), alt: [...new Set([...(keep.alt || [altKey(keep)]), ...(drop.alt || [altKey(drop)])])] });
  const pick = (a, b) => (b.loss > a.loss ? merge(b, a) : merge(a, b));
  // same game, same side, same best move, within two moves
  const byGame = [], last = new Map();
  for (const p of list) {
    const g = (p.link || p.date + p.opponent) + p.color + p.best, prev = last.get(g);
    if (prev !== undefined && Math.abs(byGame[prev].moveNo - p.moveNo) <= 2) { byGame[prev] = pick(byGame[prev], p); continue; }
    last.set(g, byGame.length); byGame.push({ ...p, times: 1, alt: [altKey(p)] });
  }
  // same position anywhere
  const byPos = new Map();
  for (const p of byGame) { const k = posOf(p.fen), have = byPos.get(k); byPos.set(k, have ? pick(have, p) : p); }
  return [...byPos.values()];
}
export function buildReport(games) {
  const done = games.filter((g) => g.moves);
  const rep = { games: done.length, record: { win: 0, draw: 0, loss: 0 }, accuracy: 0, counts: { blunder: 0, mistake: 0, inaccuracy: 0 } };
  const phase = { opening: { acc: 0, n: 0, loss: 0 }, middlegame: { acc: 0, n: 0, loss: 0 }, endgame: { acc: 0, n: 0, loss: 0 } };
  const tagStats = {};
  const puzzles = [];
  let accSum = 0, accN = 0, lowTimeMistakes = 0, mistakesWithClock = 0, totalMistakes = 0;
  for (const g of done) {
    if (rep.record[g.outcome] !== undefined) rep.record[g.outcome]++;
    if (g.accuracy !== null) { accSum += g.accuracy; accN++; }
    for (const k in rep.counts) rep.counts[k] += g.counts[k];
    for (const m of g.userMoves) {
      phase[m.phase].acc += m.acc; phase[m.phase].n++; phase[m.phase].loss += m.loss;
      if (m.cls === 'mistake' || m.cls === 'blunder') {
        totalMistakes++;
        if (m.clock !== undefined) { mistakesWithClock++; if (m.lowTime) lowTimeMistakes++; }
        for (const t of m.tags || []) {
          tagStats[t] = tagStats[t] || { tag: t, count: 0, loss: 0, games: new Set(), examples: [] };
          tagStats[t].count++; tagStats[t].loss += m.loss; tagStats[t].games.add(g);
          tagStats[t].examples.push({ g, m });
        }
        if (m.best) {
          puzzles.push({
            id: puzzles.length, fen: g.plies[m.i].before, best: m.best, bestSan: m.bestSan, pvSan: m.pvSan, pv: m.pv,
            played: m.san, loss: m.loss, cls: m.cls, primary: m.primary, tags: m.tags,
            moveNo: Math.floor(m.i / 2) + 1, color: m.color, opponent: g.opponent, link: g.link, date: g.date, replySan: m.replySan,
            mateIn: m.mateIn, endTheme: m.endTheme, tcls: g.tc ? g.tc.cls : null, elo: parseInt(g.userElo, 10) || null,
            clock: clockNote(g, m),
            playedUci: g.plies[m.i].uci,
            replyPv: (m.replyPv || []).slice(0, 8),
            priorFen: g.plies[Math.max(0, m.i - 10)].before,
            prior: g.plies.slice(Math.max(0, m.i - 10), m.i).map((x) => x.uci),
            gameNext: g.plies.slice(m.i, m.i + 10).map((x) => x.uci),
          });
        }
      }
    }
  }
  rep.accuracy = accN ? accSum / accN : 0;
  for (const k in phase) phase[k].avgAcc = phase[k].n ? phase[k].acc / phase[k].n : null;
  for (const k in phase) phase[k].lossPerMove = phase[k].n ? phase[k].loss / phase[k].n : null;
  rep.phase = phase;
  rep.lowTime = { count: lowTimeMistakes, of: mistakesWithClock, share: mistakesWithClock ? lowTimeMistakes / mistakesWithClock : 0 };
  rep.totalMistakes = totalMistakes;
  try { rep.tilt = tiltStats(games); } catch (e) { rep.tilt = null; }
  try { rep.clock = clockStats(done); } catch (e) { rep.clock = null; }
  // Endgames you let slip: winning endgames you didn't win, and holdable ones you lost
  rep.endgames = [];
  for (const g of done) {
    if (!g.userMoves || g.outcome === 'unknown') continue;
    const fmtEv = (m) => { const ev = m.evBefore || {}; if (ev.mate !== undefined && ev.mate !== null) { const x = g.userColor === 'w' ? ev.mate : -ev.mate; return (x > 0 ? '' : '−') + 'M' + Math.abs(x); } const v = (g.userColor === 'w' ? ev.cp : -ev.cp) / 100; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v || 0).toFixed(1); };
    let m = null, goal = null;
    if (g.outcome !== 'win') { m = g.userMoves.find((x) => x.phase === 'endgame' && x.wpBefore >= 80 && x.wpBefore < 99.5); goal = 'win'; }
    if (!m && g.outcome === 'loss') { m = g.userMoves.find((x) => x.phase === 'endgame' && x.wpBefore >= 35 && x.wpBefore < 80 && x.loss >= 20); goal = 'draw'; }
    if (!m) continue;
    const fen = g.plies[m.i].before;
    if (rep.endgames.some((e) => e.key === fen.split(' ').slice(0, 4).join(' ') + '|endgame')) continue; // same position from another game
    rep.endgames.push({ fen, color: m.color, goal, evalText: fmtEv(m), wp: m.wpBefore, opponent: g.opponent, moveNo: Math.floor(m.i / 2) + 1, date: g.date, link: g.link, outcome: g.outcome, tcls: g.tc ? g.tc.cls : null, tc: g.tc && g.tc.base ? { base: g.tc.base, inc: g.tc.inc || 0 } : null, left: m.clockBefore ?? null, key: fen.split(' ').slice(0, 4).join(' ') + '|endgame' });
  }
  rep.endgames.sort((a, b) => (a.goal === b.goal ? 0 : a.goal === 'win' ? -1 : 1) || b.wp - a.wp);

  // Weaknesses: rank by total win% lost
  const list = Object.values(tagStats).map((s) => ({ ...s, games: s.games.size, avgLoss: s.loss / s.count, info: TAGS[s.tag] }));
  list.sort((a, b) => b.loss - a.loss);
  rep.weaknesses = list;
  rep.puzzles = dedupePuzzles(puzzles).sort((a, b) => b.loss - a.loss).map((p, i) => ({ ...p, id: i }));

  // Openings
  const ops = {};
  for (const g of done) {
    const fam = openingFamily(g.opening);
    const key = g.userColor + '|' + fam;
    ops[key] = ops[key] || { color: g.userColor, family: fam, names: {}, games: 0, w: 0, d: 0, l: 0, wpOut: 0, slips: [] };
    const o = ops[key];
    o.games++; o.names[g.opening] = (o.names[g.opening] || 0) + 1;
    if (g.outcome === 'win') o.w++; else if (g.outcome === 'draw') o.d++; else if (g.outcome === 'loss') o.l++;
    o.wpOut += g.wpOutOfOpening;
    const slip = g.userMoves.find((m) => m.i < 24 && (m.cls !== 'ok'));
    if (slip) {
      const p = g.plies[slip.i];
      o.slips.push({ fen: p.before, played: slip.san, best: slip.bestSan || (slip.best ? uciToSan(p.before, slip.best) : '?'), loss: slip.loss, moveNo: Math.floor(slip.i / 2) + 1, color: slip.color, link: g.link, line: g.plies.slice(0, slip.i).map((x) => x.san) });
    }
  }
  rep.openings = Object.values(ops).map((o) => {
    o.score = o.games ? (o.w + 0.5 * o.d) / o.games : 0;
    o.wpOut = o.games ? o.wpOut / o.games : 50;
    // Group repeated slips at the same position
    const byFen = {};
    for (const s of o.slips) { const k = s.fen.split(' ').slice(0, 4).join(' ') + s.played; (byFen[k] = byFen[k] || { ...s, times: 0 }).times++; }
    o.slipGroups = Object.values(byFen).sort((a, b) => b.times - a.times || b.loss - a.loss);
    o.topName = Object.entries(o.names).sort((a, b) => b[1] - a[1])[0][0];
    return o;
  }).sort((a, b) => b.games - a.games);
  return rep;
}

export function lineToText(line) {
  return line.map((s, i) => (i % 2 === 0 ? (i / 2 + 1) + '. ' : '') + s).join(' ');
}
export { PIECE_NAMES };
