// Practice puzzles from outside your games: a curated set from the Lichess puzzle database (CC0,
// https://database.lichess.org/#puzzles), built by dev/puzzles/build.py into puzzles/r<band>.json.
// Loaded one 100-point rating band at a time, as needed.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';

const bands = new Map(); // band -> rows, or a promise while loading
const BAND_MIN = 600, BAND_MAX = 2800;
const bandOf = (r) => Math.max(BAND_MIN, Math.min(BAND_MAX, Math.floor(r / 100) * 100));

function loadBand(b) {
  if (bands.has(b)) return Promise.resolve(bands.get(b));
  const pr = fetch(new URL(`../puzzles/r${b}.json`, import.meta.url)).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  bands.set(b, pr);
  return pr.then((rows) => { bands.set(b, rows); return rows; });
}
// Get the bands around a rating ready (call ahead of time; picking only uses bands already loaded)
export function prefetch(rating) { const b = bandOf(rating); return Promise.all([b - 100, b, b + 100].filter((x) => x >= BAND_MIN && x <= BAND_MAX).map(loadBand)); }
const ready = (b) => Array.isArray(bands.get(b)) ? bands.get(b) : [];

// Theme names from Lichess that are worth showing ("fork", "mateIn2" ...), and friendlier words for them
const SKIP = new Set(['short', 'long', 'veryLong', 'oneMove', 'opening', 'middlegame', 'endgame', 'crushing', 'advantage', 'equality', 'master', 'masterVsMaster', 'superGM', 'mate']);
export const themeWords = (themes) => themes.filter((t) => !SKIP.has(t)).slice(0, 3).map((t) => (/^mateIn\d$/.test(t) ? `mate in ${t.slice(6)}` : t.replace(/([A-Z])/g, ' $1').toLowerCase()));

// A database row as a puzzle on our board. Lichess puzzles start one move earlier (the opponent's move);
// we show that move played in, then it's your turn. tagFor: our tags whose Lichess theme this puzzle has.
export function toPuzzle(row, tagThemes) {
  const [id, fen0, mv, rating, rd, th] = row;
  const ms = mv.split(' ');
  const c = new Chess(fen0);
  try { c.move({ from: ms[0].slice(0, 2), to: ms[0].slice(2, 4), promotion: ms[0][4] || 'q' }); } catch (e) { return null; }
  const fen = c.fen(), best = ms[1];
  let bestSan = best;
  try { bestSan = new Chess(fen).move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] || 'q' }).san; } catch (e) { return null; }
  const themes = th.split(' ');
  const tags = Object.keys(tagThemes).filter((t) => themes.includes(tagThemes[t]));
  const mate = themes.find((x) => /^mateIn\d$/.test(x));
  return {
    ext: true, lid: id, row, fen, priorFen: fen0, prior: [ms[0]], best, bestSan, pv: ms.slice(1), color: c.turn(),
    rating, rd, themes, tags, primary: tags[0] || null, cls: 'practice', played: null, playedUci: null,
    moveNo: parseInt(fen.split(' ')[5], 10) || 1, mateIn: mate ? parseInt(mate.slice(6), 10) : undefined, tcls: null,
  };
}

// Pick one puzzle near `target` you haven't tried. Leans toward your weak themes (wantThemes) most of the time;
// with themes checked in the filter (onlyThemes), only those. tried(row) says whether you've done it before.
export function pick(target, { wantThemes = [], onlyThemes = null, tried = () => false, tagThemes = {} } = {}) {
  const b = bandOf(target);
  for (const spread of [120, 250, 450]) {
    const rows = [b - 100, b, b + 100, b - 200, b + 200].flatMap(ready).filter((x) => Math.abs(x[3] - target) <= spread && !tried(x));
    let pool = rows;
    if (onlyThemes && onlyThemes.length) pool = rows.filter((x) => onlyThemes.some((t) => x[5].split(' ').includes(t)));
    else if (wantThemes.length && Math.random() < 0.6) { const w = rows.filter((x) => wantThemes.some((t) => x[5].split(' ').includes(t))); if (w.length) pool = w; }
    if (pool.length) {
      const p = toPuzzle(pool[Math.floor(Math.random() * pool.length)], tagThemes);
      if (p) return p;
    }
  }
  return null;
}
