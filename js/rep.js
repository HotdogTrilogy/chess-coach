// Repertoire trainer: your opening repertoire, built from the moves you actually play (with your usual
// mistakes swapped for the better move), practiced against the replies your opponents actually make.
// Each of your moves is a card with spaced repetition; you train whole lines from move 1.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { cgOptions, soundForMove, playSound } from './board.js?v=20261218193528';
import { uciToSan } from './analyze.js?v=20261218193528';
import { bookInfo, bookAt, loadBook } from './book.js?v=20261218193528';
import * as prog from './pzprogress.js?v=20261218193528';

const MAXPLY = 24;          // repertoire covers the first 12 moves
const EDIT_KEY = 'wsc-rep-edits';
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
const START = new Chess().fen();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- your changes (synced to the account) ---------- */
let edits = {}, saveRemote = null;
try { edits = JSON.parse(localStorage.getItem(EDIT_KEY) || '{}'); } catch (e) { edits = {}; }
export function setRepRemote(save, remoteEdits) {
  saveRemote = save;
  if (remoteEdits && typeof remoteEdits === 'object') { edits = { ...remoteEdits }; try { localStorage.setItem(EDIT_KEY, JSON.stringify(edits)); } catch (e) { /* ignore */ } }
}
function saveEdits() {
  try { localStorage.setItem(EDIT_KEY, JSON.stringify(edits)); } catch (e) { /* ignore */ }
  if (saveRemote) saveRemote(edits).catch((e) => console.warn('Could not save repertoire changes', e));
}
export const editCount = (color) => Object.keys(edits).filter((k) => k.split(' ')[1] === color).length;
export function resetEdits(color) { for (const k of Object.keys(edits)) if (k.split(' ')[1] === color) delete edits[k]; saveEdits(); }
export function setMove(fen, san) { edits[key(fen)] = san; saveEdits(); }

/* ---------- build ---------- */
// games: analyzed games (with plies and userMoves). Returns { color, cards: Map(key -> card), lines: [...] }
export function buildRepertoire(games, color) {
  const stats = new Map();
  let n = 0;
  for (const g of games) {
    if (g.userColor !== color || !g.plies) continue;
    n++;
    const byI = new Map((g.userMoves || []).map((m) => [m.i, m]));
    for (let i = 0; i < Math.min(g.plies.length, MAXPLY); i++) {
      const p = g.plies[i], k = key(p.before);
      let s = stats.get(k);
      if (!s) stats.set(k, (s = { fen: p.before, n: 0, my: new Map(), opp: new Map() }));
      s.n++;
      if (p.color === color) {
        const r = s.my.get(p.san) || { n: 0, bad: 0, best: {} };
        r.n++;
        const um = byI.get(i);
        if (um && um.cls && um.cls !== 'ok') {
          r.bad++;
          const b = um.bestSan || (um.best ? uciToSan(p.before, um.best) : null);
          if (b) r.best[b] = (r.best[b] || 0) + 1;
        }
        s.my.set(p.san, r);
      } else s.opp.set(p.san, (s.opp.get(p.san) || 0) + 1);
    }
  }
  const tryBuild = (min) => {
    const cards = new Map(), lines = [];
    const walk = (fen, ply, path, pathCards) => {
      const k = key(fen), s = stats.get(k), turn = fen.split(' ')[1];
      const leaf = () => { if (pathCards.length) lines.push({ moves: path.slice(), cards: pathCards.slice() }); };
      if (ply >= MAXPLY) return leaf();
      if (turn === color) {
        let san = edits[k], reason = 'edit', usual = null;
        if (!san) {
          if (!s || s.n < min || !s.my.size) return leaf();
          const [top, r] = [...s.my.entries()].sort((a, b) => b[1].n - a[1].n)[0];
          usual = top;
          if (r.bad / r.n >= 0.5 && Object.keys(r.best).length) { san = Object.entries(r.best).sort((a, b) => b[1] - a[1])[0][0]; reason = 'fix'; }
          else { san = top; reason = 'yours'; }
        }
        const c = new Chess(fen); let mv = null;
        try { mv = c.move(san); } catch (e) { /* edit no longer legal */ }
        if (!mv) return leaf();
        if (!cards.has(k)) cards.set(k, { k, fen, san: mv.san, reason, usual, ply, ref: { fen, played: 'rep:' + mv.san } });
        path.push(mv.san); pathCards.push(k);
        walk(c.fen(), ply + 1, path, pathCards);
        path.pop(); pathCards.pop();
      } else {
        const replies = s ? [...s.opp.entries()].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, 4) : [];
        if (!replies.length) return leaf();
        for (const [san] of replies) {
          const c = new Chess(fen); let mv = null;
          try { mv = c.move(san); } catch (e) { continue; }
          path.push(mv.san); walk(c.fen(), ply + 1, path, pathCards); path.pop();
        }
      }
    };
    walk(START, 0, [], []);
    return { cards, lines };
  };
  let built = tryBuild(n >= 40 ? 2 : 1);
  if (built.lines.length < 3 && n >= 40) built = tryBuild(1);
  // name each line after the deepest named opening it reaches
  for (const l of built.lines) l.name = lineName(l.moves);
  return { color, games: n, ...built };
}
function lineName(moves) {
  const c = new Chess(), fens = [c.fen()];
  for (const m of moves) { c.move(m); fens.push(c.fen()); }
  const info = bookInfo(fens);
  return info && info.opening ? info.opening.name : '';
}

export function repSummary(rep) {
  const cs = [...rep.cards.values()];
  const st = (c) => prog.repState(c.ref);
  return { cards: cs.length, lines: rep.lines.length, newN: cs.filter((c) => st(c) === 'new').length, due: cs.filter((c) => st(c) === 'due').length, learned: cs.filter((c) => st(c) === 'later').length, fixes: cs.filter((c) => c.reason === 'fix').length, missed: cs.filter((c) => prog.repMissed(c.ref)).length };
}

/* ---------- training ---------- */
let el = null, cg = null, R = null, queue = [], li = 0, ply = 0, chess = null, mode = 'train', token = 0, missedHere = false, lastWrong = null, hooks = {}, done = { ok: 0, miss: 0 }, lineMissed = false, requeued = new Set();
const lineNow = () => queue[li];
function say(html, kind = '') { const f = $('rpMsg'); f.innerHTML = html; f.className = 'feedback ' + kind; }
function dests() { const d = new Map(); for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); } return d; }
const myTurn = () => chess.turn() === R.color;
function sync(lastMove) {
  const mine = myTurn() && ply < lineNow().moves.length;
  const cfg = { fen: chess.fen(), turnColor: chess.turn() === 'w' ? 'white' : 'black', check: chess.inCheck(), movable: { color: mine ? (R.color === 'w' ? 'white' : 'black') : undefined, dests: mine ? dests() : new Map() } };
  if (lastMove) cfg.lastMove = lastMove;
  cg.set(cfg);
  $('rpCount').textContent = `Line ${li + 1} of ${queue.length} · ${done.ok} right${done.miss ? ` · ${done.miss} to review` : ''}`;
  $('rpName').textContent = lineNow().name || '';
}
function arrow(san) {
  const c = new Chess(chess.fen()); let mv = null; try { mv = c.move(san); } catch (e) { /* none */ }
  cg.setAutoShapes(mv ? [{ orig: mv.from, dest: mv.to, brush: 'green' }] : []);
}
function cardAt() { return R.cards.get(key(chess.fen())); }
function step() {
  const l = lineNow(), t = token;
  cg.setAutoShapes([]);
  if (ply >= l.moves.length) {
    // a line you slipped on comes back once at the end of the session
    let again = false;
    if (lineMissed && mode !== 'learn' && !requeued.has(l)) { requeued.add(l); queue.push(l); again = true; }
    say(`✓ End of this line.${again ? ' You slipped once, so it comes back at the end.' : ''}${li < queue.length - 1 ? ' Next one coming up.' : ' That\'s the session!'}`, 'ok');
    $('rpChange').classList.add('hidden');
    if (li < queue.length - 1) setTimeout(() => { if (t === token) loadLine(li + 1); }, 1100);
    else { $('rpNext').classList.add('hidden'); setTimeout(() => { if (t === token && hooks.onDone) hooks.onDone(done); }, 0); }
    return;
  }
  if (!myTurn()) {
    setTimeout(() => {
      if (t !== token) return;
      const mv = chess.move(l.moves[ply]); ply++; soundForMove(mv); sync([mv.from, mv.to]); step();
    }, ply === 0 ? 450 : 520);
    return;
  }
  missedHere = false; lastWrong = null;
  const card = cardAt();
  const st = card ? prog.repState(card.ref) : 'later';
  if (mode === 'learn' && st === 'new') {
    arrow(card.san);
    say(`<b>New move:</b> play <b>${esc(card.san)}</b>.${card.reason === 'fix' ? ` (In your games you usually play ${esc(card.usual)} here, which the engine flags as a mistake.)` : ''}`);
  } else say(`Your move. What do you play here?${card && prog.repMissed(card.ref) ? ' <span class="pz-again">Missed before</span>' : ''}`);
  sync();
}
async function onMove(orig, dest) {
  const l = lineNow(), want = l.moves[ply], card = cardAt();
  const before = chess.fen();
  let mv = null; try { mv = chess.move({ from: orig, to: dest, promotion: 'q' }); } catch (e) { /* illegal */ }
  if (!mv) { sync(); return; }
  if (mv.san === want) {
    soundForMove(mv, true);
    if (card) {
      const st = prog.repState(card.ref);
      if (mode === 'learn' && st === 'new') prog.recordRep(card.ref, 'seen');
      else if (!missedHere && st !== 'later') { prog.recordRep(card.ref, true); done.ok++; }
      else if (!missedHere) done.ok++;
    }
    ply++; $('rpChange').classList.add('hidden'); cg.setAutoShapes([]);
    say(missedHere ? 'That\'s it.' : '✓ Right.', 'ok');
    sync([mv.from, mv.to]);
    setTimeout(step, 250);
    return;
  }
  // another good book move (in the opening book and rated close by the engine): fine, just not your repertoire move
  const book = bookAt(before);
  if (book && book.moves.includes(mv.san) && hooks.altOk && !missedHere) {
    const t = token, uci = mv.from + mv.to + (mv.promotion || '');
    chess = new Chess(before);
    cg.set({ movable: { color: undefined, dests: new Map() } });
    say('Checking…');
    let good = false;
    try { good = await hooks.altOk(before, uci); } catch (e) { /* treat as a miss */ }
    if (t !== token) return;
    if (!good) { chess.move({ from: orig, to: dest, promotion: 'q' }); return missMove(mv, before, want, card); }
    chess = new Chess(before);
    arrow(want);
    say(`<b>${esc(mv.san)}</b> is a good move too (it's in the opening book). Your repertoire move here is <b>${esc(want)}</b> (green arrow).`);
    lastWrong = mv.san;
    $('rpChange').textContent = `Make ${mv.san} my move here instead`;
    $('rpChange').classList.remove('hidden');
    sync();
    return;
  }
  missMove(mv, before, want, card);
}
// not your repertoire move
function missMove(mv, before, want, card) {
  chess = new Chess(before);
  playSound('wrong');
  lineMissed = true;
  if (card && !missedHere) { prog.recordRep(card.ref, false); done.miss++; }
  missedHere = true; lastWrong = mv.san;
  arrow(want);
  say(`Your repertoire move here is <b>${esc(want)}</b> (green arrow).`, 'bad');
  $('rpChange').textContent = `Make ${mv.san} my move here instead`;
  $('rpChange').classList.remove('hidden');
  sync();
}
if (/[?&]dev\b/.test(location.search)) window.__rp = { get fen() { return chess && chess.fen(); } };
function loadLine(i) {
  li = i; ply = 0; token++; chess = new Chess(); lineMissed = false;
  $('rpChange').classList.add('hidden'); $('rpNext').classList.remove('hidden');
  cg.set({ fen: chess.fen(), orientation: R.color === 'w' ? 'white' : 'black', lastMove: undefined, check: false });
  cg.setAutoShapes([]);
  sync(); step();
}
function changeMove() {
  if (!lastWrong) return;
  setMove(chess.fen(), lastWrong);
  say(`Done: <b>${esc(lastWrong)}</b> is now your move here. Your repertoire updates when you close this.`, 'ok');
  $('rpChange').classList.add('hidden');
  if (hooks.onEdit) hooks.onEdit();
  const t = token;
  setTimeout(() => { if (t === token) (li < queue.length - 1 ? loadLine(li + 1) : close()); }, 1300);
}

// Lines for a session: ones with moves due for review first, then ones with new moves (learn mode)
export function sessionLines(rep, which, max = 8) {
  const has = (l, s) => l.cards.some((k) => (s === 'missed' ? prog.repMissed(rep.cards.get(k).ref) : prog.repState(rep.cards.get(k).ref) === s));
  const pick = rep.lines.filter((l) => has(l, which));
  // spread out: prefer lines that share fewer moves with the previous pick
  return pick.slice(0, max);
}
export function openTrainer(rep, lines, opts = {}) {
  if (!lines.length) return;
  R = rep; queue = lines.slice(); mode = opts.mode || 'train'; hooks = opts; done = { ok: 0, miss: 0 }; requeued = new Set();
  loadBook();
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop drill-backdrop rep-backdrop';
    el.innerHTML = `<div class="bs-panel drill-panel rep-panel" role="dialog" aria-modal="true" aria-labelledby="rpTitle">
      <div class="bs-head"><div><h2 id="rpTitle">Repertoire</h2><p class="small muted" id="rpCount" style="margin:2px 0 0"></p></div><button type="button" class="btn ghost" id="rpClose" style="padding:7px 14px">Done</button></div>
      <div class="drill-grid">
        <div class="board drill-board" id="rpBoard"></div>
        <div class="drill-side">
          <p class="small muted rp-name" id="rpName"></p>
          <div class="feedback" id="rpMsg"></div>
          <div class="actions">
            <button type="button" class="btn secondary" id="rpHint">Show move</button>
            <button type="button" class="btn ghost" id="rpNext">Skip line</button>
          </div>
          <button type="button" class="linkbtn hidden" id="rpChange"></button>
          <p class="small muted rp-help">Your opponent's moves play themselves, using the replies your opponents actually make against you. Moves you know come back less often; misses come back soon.</p>
        </div>
      </div>
    </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) close(); });
    $('rpClose').addEventListener('click', close);
    $('rpNext').addEventListener('click', () => (li < queue.length - 1 ? loadLine(li + 1) : close()));
    $('rpChange').addEventListener('click', changeMove);
    $('rpHint').addEventListener('click', () => {
      if (!myTurn()) return;
      const want = lineNow().moves[ply], card = cardAt();
      if (card && !missedHere && !(mode === 'learn' && prog.repState(card.ref) === 'new')) { prog.recordRep(card.ref, false); done.miss++; }
      missedHere = true; lineMissed = true; arrow(want); say(`Play <b>${esc(want)}</b>.`); sync();
    });
  }
  el.classList.remove('hidden'); document.body.style.overflow = 'hidden';
  $('rpTitle').textContent = `${mode === 'learn' ? 'Learn' : 'Train'}: your repertoire as ${R.color === 'w' ? 'White' : 'Black'}`;
  const look = cgOptions();
  const cfg = { ...look, fen: START, orientation: R.color === 'w' ? 'white' : 'black', movable: { ...look.movable, free: false, color: undefined, dests: new Map(), events: { after: onMove } }, drawable: { enabled: false, visible: true } };
  if (!cg) cg = Chessground($('rpBoard'), cfg); else cg.set(cfg);
  setTimeout(() => cg.redrawAll(), 30);
  loadLine(0);
}
function close() {
  token++;
  if (!el) return;
  el.classList.add('hidden'); document.body.style.overflow = '';
  if (hooks.onClose) setTimeout(hooks.onClose, 0);
}

// Text of a line for the list: "1. e4 e5 2. Nf3 Nc6"
export function lineText(moves) { let out = ''; moves.forEach((m, i) => { if (i % 2 === 0) out += `${i / 2 + 1}. `; out += m + ' '; }); return out.trim(); }
export const _test = { state: () => (chess && queue[li] ? { fen: chess.fen(), want: queue[li].moves[ply], mine: myTurn(), li, n: queue.length, ply } : null) };
