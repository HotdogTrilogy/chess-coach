// Plain-language chess ideas for puzzle explanations: forks, discovered attacks, hanging pieces,
// threats, and what material changes hands along a line. Pure chess.js, no engine.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const PLURAL = { p: 'pawns', n: 'knights', b: 'bishops', r: 'rooks', q: 'queens', k: 'kings' };
const other = (c) => (c === 'w' ? 'b' : 'w');
const SQS = []; for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) SQS.push(f + r);

function pieces(c, color) { const out = []; for (const s of SQS) { const p = c.get(s); if (p && p.color === color) out.push({ sq: s, type: p.type }); } return out; }
const attackersOf = (c, sq, color) => { try { return c.attackers(sq, color); } catch (e) { return []; } };
// cheapest attacker value (or Infinity)
function cheapest(c, sq, color) { let v = Infinity; for (const a of attackersOf(c, sq, color)) { const p = c.get(a); if (p && VAL[p.type] < v) v = VAL[p.type]; } return v; }
// Is the piece on sq (owned by `owner`) en prise: attacked and either undefended or attacked by something cheaper?
export function enPrise(c, sq, owner) {
  const p = c.get(sq); if (!p || p.type === 'k') return false;
  const by = cheapest(c, sq, other(owner)); if (by === Infinity) return false;
  return attackersOf(c, sq, owner).length === 0 || by < VAL[p.type];
}
// A position with the other side to move (a "null move"), to ask "what is being threatened?"
function flipTurn(fen) { const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-'; return f.join(' '); }

// "a knight and two pawns"
export function listPieces(types) {
  const n = {}; for (const t of types) n[t] = (n[t] || 0) + 1;
  const parts = Object.keys(n).sort((a, b) => VAL[b] - VAL[a]).map((t) => (n[t] === 1 ? `a ${NAME[t]}` : `${['', '', 'two', 'three', 'four'][n[t]] || n[t]} ${PLURAL[t]}`));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
}

// What changes hands along a line (array of chess.js move objects starting from the side `me`)
export function captures(moves, me) {
  const won = [], lost = [];
  for (const m of moves) if (m.captured) (m.color === me ? won : lost).push(m.captured);
  // equal trades cancel out
  for (let i = won.length - 1; i >= 0; i--) { const j = lost.indexOf(won[i]); if (j >= 0) { won.splice(i, 1); lost.splice(j, 1); } }
  return { won, lost, net: won.reduce((s, t) => s + VAL[t], 0) - lost.reduce((s, t) => s + VAL[t], 0) };
}

// After a move: enemy pieces the moved piece now attacks that matter (the king, something worth more, or undefended)
export function forkTargets(fenAfter, sq, me) {
  const c = new Chess(fenAfter), mover = c.get(sq); if (!mover) return [];
  const out = [];
  for (const t of pieces(c, other(me))) {
    if (!attackersOf(c, t.sq, me).includes(sq)) continue;
    if (t.type === 'k' || VAL[t.type] > VAL[mover.type] || attackersOf(c, t.sq, other(me)).length === 0) out.push(t);
  }
  return out;
}
// After a move: a different piece of yours now hits the king or something big (discovered attack)
export function discovered(fenBefore, fenAfter, from, to, me) {
  const b = new Chess(fenBefore), a = new Chess(fenAfter), out = [];
  for (const t of pieces(a, other(me))) {
    if (t.type !== 'k' && VAL[t.type] < 5) continue;
    const now = attackersOf(a, t.sq, me).filter((s) => s !== to);
    const before = new Set(attackersOf(b, t.sq, me));
    const fresh = now.filter((s) => !before.has(s));
    if (fresh.length) out.push({ target: t, by: { sq: fresh[0], type: a.get(fresh[0]).type } });
  }
  return out;
}
// Your pieces the opponent could win right now if it were their move
export function threatened(fen, me) {
  let c; try { c = new Chess(flipTurn(fen)); } catch (e) { return []; }
  return pieces(c, me).filter((p) => p.type !== 'k' && enPrise(c, p.sq, me)).sort((x, y) => VAL[y.type] - VAL[x.type]);
}
export const pieceAt = (p) => `${NAME[p.type]} on ${p.sq}`;

// Enemy pieces (and loose pawns) the piece on sq attacks
export function attacks(fenAfter, sq, me) {
  const c = new Chess(fenAfter), out = [];
  for (const t of pieces(c, other(me))) {
    if (t.type === 'k' || !attackersOf(c, t.sq, me).includes(sq)) continue;
    if (t.type !== 'p' || attackersOf(c, t.sq, other(me)).length === 0) out.push(t);
  }
  return out.sort((x, y) => VAL[y.type] - VAL[x.type]);
}

// Is the opponent threatening checkmate in one (if it were their move)? Returns { san, piece, to, backers: [{type, sq}] } or null
export function mateThreat(fen, me) {
  let c; try { c = new Chess(flipTurn(fen)); } catch (e) { return null; }
  if (c.inCheck()) return null;
  for (const m of c.moves({ verbose: true })) {
    c.move(m);
    const mate = c.isCheckmate();
    let backers = [];
    if (mate) backers = attackersOf(c, m.to, other(me)).filter((s) => s !== m.to).map((s) => ({ sq: s, type: c.get(s).type }));
    c.undo();
    if (mate) return { san: m.san, piece: m.piece, to: m.to, from: m.from, backers };
  }
  return null;
}

/* ---------- lines, pins, skewers, traps, threats, passed pawns ---------- */
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
const sqOf = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null);
// Along each line from a slider of yours: the first enemy piece hit and the one right behind it
function rays(c, sq) {
  const p = c.get(sq); if (!p || !DIRS[p.type]) return [];
  const f0 = sq.charCodeAt(0) - 97, r0 = +sq[1] - 1, out = [];
  for (const [df, dr] of DIRS[p.type]) {
    let f = f0 + df, r = r0 + dr, first = null;
    while (sqOf(f, r)) {
      const s = sqOf(f, r), x = c.get(s);
      if (x) {
        if (!first) { if (x.color === p.color) break; first = { sq: s, type: x.type }; }
        else { if (x.color !== p.color) out.push({ front: first, back: { sq: s, type: x.type } }); break; }
      }
      f += df; r += dr;
    }
  }
  return out;
}
// After your move: a pin (front piece can't move without exposing something bigger) or a skewer (bigger piece in front)
export function pinsAndSkewers(fenAfter, sq, me) {
  const c = new Chess(fenAfter), out = [];
  for (const { front, back } of rays(c, sq)) {
    if (back.type === 'k' || VAL[back.type] > VAL[front.type]) out.push({ kind: 'pin', front, back, absolute: back.type === 'k' });
    else if ((front.type === 'k' || VAL[front.type] > VAL[back.type]) && back.type !== 'p') out.push({ kind: 'skewer', front, back });
  }
  return out;
}
// Is the enemy piece on sq trapped: under attack, and every square it can go to loses it too?
export function trapped(fenWithOwnerToMove, sq) {
  const c = new Chess(fenWithOwnerToMove), p = c.get(sq);
  if (!p || p.type === 'k' || p.type === 'p' || p.color !== c.turn()) return false;
  if (!enPrise(c, sq, p.color)) return false;
  const moves = c.moves({ square: sq, verbose: true });
  for (const m of moves) {
    if (m.captured && VAL[m.captured] >= VAL[p.type]) return false; // it can take something worth as much
    c.move(m);
    const lost = enPrise(c, m.to, p.color);
    c.undo();
    if (!lost) return false;
  }
  return true;
}
// What you threaten after your move (if you could move again): pieces you'd win, or a checkmate
export function newThreats(fenBefore, fenAfter, me) {
  const before = new Set(threatened(fenBefore, other(me)).map((t) => t.sq));
  const now = threatened(fenAfter, other(me)).filter((t) => !before.has(t.sq) && t.type !== 'p');
  const mate = mateThreat(fenAfter, other(me)); // can you mate if it were your move?
  return { pieces: now, mate };
}
export function isPassed(c, sq) {
  const p = c.get(sq); if (!p || p.type !== 'p') return false;
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1, dir = p.color === 'w' ? 1 : -1;
  for (let ff = f - 1; ff <= f + 1; ff++) for (let rr = r + dir; rr >= 0 && rr < 8; rr += dir) {
    const s = sqOf(ff, rr); if (!s) continue;
    const x = c.get(s); if (x && x.type === 'p' && x.color !== p.color) return false;
  }
  return true;
}
// Which enemy pieces the piece on sq was guarding
export function guarding(c, sq) {
  const p = c.get(sq); if (!p) return [];
  const out = [];
  for (const t of pieces(c, p.color)) if (t.sq !== sq && t.type !== 'k' && attackersOf(c, t.sq, p.color).includes(sq)) out.push(t);
  return out;
}
export function undeveloped(c, color) {
  const home = color === 'w' ? { b1: 'n', g1: 'n', c1: 'b', f1: 'b' } : { b8: 'n', g8: 'n', c8: 'b', f8: 'b' };
  return Object.entries(home).filter(([s, t]) => { const x = c.get(s); return x && x.type === t && x.color === color; }).length;
}
export { flipTurn };
