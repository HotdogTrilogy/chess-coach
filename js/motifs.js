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
