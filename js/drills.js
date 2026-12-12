// Opening drills: replay the line from move 1 (opponent moves play themselves, you play yours),
// then find the stronger move at the spot where you usually go wrong.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { cgOptions, soundForMove, playSound } from './board.js?v=20261212102325';

let el = null, cg = null, list = [], idx = 0, hooks = {}, chess = null, ply = 0, state = 'line', tries = 0, token = 0, lastFocus = null;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function dests() { const d = new Map(); for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); } return d; }
const myColor = () => (list[idx].color === 'w' ? 'white' : 'black');
function say(html, kind = '') { const f = $('drMsg'); f.innerHTML = html; f.className = 'feedback ' + kind; }
function sync(lastMove) {
  const mine = chess.turn() === list[idx].color && state !== 'done';
  const cfg = { fen: chess.fen(), turnColor: chess.turn() === 'w' ? 'white' : 'black', check: chess.inCheck(),
    movable: { color: mine ? myColor() : undefined, dests: mine ? dests() : new Map() } };
  if (lastMove) cfg.lastMove = lastMove; // otherwise keep the last move highlighted
  cg.set(cfg);
  $('drSkip').classList.toggle('hidden', state !== 'line');
  $('drShow').classList.toggle('hidden', state !== 'key');
}
function playSan(san) { const mv = chess.move(san); ply++; soundForMove(mv); return mv; }
// Opponent moves in the line play themselves
function advance() {
  const d = list[idx], t = token;
  if (ply >= d.line.length) { atKey(); return; }
  if (chess.turn() !== d.color) {
    setTimeout(() => { if (t !== token) return; const mv = playSan(d.line[ply]); sync([mv.from, mv.to]); advance(); }, ply === 0 ? 350 : 450);
  } else {
    sync();
    say(`Play your move in the <b>${esc(d.family)}</b>, the way you usually do.`);
  }
}
function atKey() {
  const d = list[idx]; state = 'key'; tries = 0;
  sync();
  say(`<b>Key moment.</b> In your games you played <b>${esc(d.played)}</b> here${d.times > 1 ? ` (${d.times} times)` : ''}. Find the stronger move.`);
}
function onMove(orig, dest) {
  const d = list[idx];
  let mv = null;
  try { mv = chess.move({ from: orig, to: dest, promotion: 'q' }); } catch (e) { /* illegal */ }
  if (!mv) { sync(); return; }
  if (state === 'line') {
    if (mv.san === d.line[ply]) { ply++; soundForMove(mv, true); sync([mv.from, mv.to]); advance(); return; }
    // not your usual move: show what you play in your games, then carry on
    chess.undo(); playSound('wrong');
    const want = d.line[ply], t = token;
    say(`In your games you play <b>${esc(want)}</b> here.`, 'bad');
    sync();
    setTimeout(() => { if (t !== token) return; const m2 = playSan(want); sync([m2.from, m2.to]); advance(); }, 900);
    return;
  }
  if (state === 'key') {
    if (mv.san === d.best || mv.san.replace(/[+#]/, '') === d.best.replace(/[+#]/, '')) {
      soundForMove(mv, true); state = 'done'; sync([mv.from, mv.to]); playSound('correct');
      say(`✓ <b>${esc(mv.san)}</b>. That's the fix! In your games you played ${esc(d.played)}.${tries ? ' It will come back so you can get it first try.' : ''}`, 'ok');
      if (!d.reported) { d.reported = true; d.solved = tries === 0; if (hooks.onResult) hooks.onResult(d, tries === 0 ? 'fixed' : 'retry'); }
      renderCount();
    } else {
      chess.undo(); tries++; playSound('wrong');
      say(`✗ <b>${esc(mv.san)}</b> isn't it. ${tries >= 2 ? 'Tap Show answer if you\'re stuck.' : 'Try again.'}`, 'bad');
      sync();
    }
  }
}
function load(i) {
  idx = Math.max(0, Math.min(i, list.length - 1)); token++;
  const d = list[idx];
  chess = new Chess(); ply = 0; state = 'line';
  $('drTitle').textContent = d.family;
  renderCount();
  const look = cgOptions();
  const cfg = { ...look, fen: chess.fen(), orientation: myColor(), turnColor: 'white', lastMove: undefined, check: false,
    movable: { ...look.movable, free: false, color: undefined, dests: new Map(), events: { after: onMove } }, drawable: { enabled: false, visible: false } };
  if (!cg) cg = Chessground($('drBoard'), cfg); else cg.set(cfg);
  setTimeout(() => cg.redrawAll(), 30);
  $('drPrev').disabled = idx === 0; $('drNext').disabled = idx === list.length - 1;
  say(`Replaying your <b>${esc(d.family)}</b> as ${d.color === 'w' ? 'White' : 'Black'} (move ${d.moveNo}).`);
  advance();
}
function renderCount() { $('drCount').textContent = `Drill ${idx + 1} of ${list.length}${list.filter((d) => d.solved).length ? ` · ${list.filter((d) => d.solved).length} fixed` : ''}`; }
function skip() {
  const d = list[idx]; token++;
  while (ply < d.line.length) { chess.move(d.line[ply]); ply++; }
  const prev = chess.history({ verbose: true }).slice(-1)[0];
  sync(prev ? [prev.from, prev.to] : undefined); atKey();
}
function showAnswer() {
  const d = list[idx]; state = 'done';
  let mv = null; try { mv = chess.move(d.best); } catch (e) { /* bad data */ }
  sync(mv ? [mv.from, mv.to] : undefined); if (mv) soundForMove(mv);
  say(`The stronger move is <b>${esc(d.best)}</b> (you played ${esc(d.played)}). This one will come back.`);
  if (!d.reported) { d.reported = true; d.solved = false; if (hooks.onResult) hooks.onResult(d, 'retry'); }
  renderCount();
}

// items: [{ ..., solved }]; opts.onResult(drill, 'fixed'|'retry'), opts.onClose()
export function openDrills(items, start = 0, opts = {}) {
  if (!items.length) return;
  hooks = opts;
  list = items.map((d) => ({ ...d, reported: false })); lastFocus = document.activeElement;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop drill-backdrop';
    el.innerHTML = `<div class="bs-panel drill-panel" role="dialog" aria-modal="true" aria-labelledby="drTitle">
      <div class="bs-head"><div><h2 id="drTitle">Opening drill</h2><p class="small muted" id="drCount" style="margin:2px 0 0"></p></div><button type="button" class="btn ghost" id="drClose" style="padding:7px 14px">Done</button></div>
      <div class="drill-grid">
        <div class="board drill-board" id="drBoard"></div>
        <div class="drill-side">
          <div class="feedback" id="drMsg"></div>
          <div class="actions">
            <button type="button" class="btn secondary" id="drSkip">Skip to key move</button>
            <button type="button" class="btn secondary hidden" id="drShow">Show answer</button>
          </div>
          <div class="pz-pager">
            <button type="button" class="btn ghost" id="drPrev">◀ Previous</button>
            <button type="button" class="btn" id="drNext">Next drill ▶</button>
          </div>
          <p class="small muted">Your opponent's moves play themselves. Play your own moves from your games, then find the stronger move at the key moment.</p>
        </div>
      </div>
    </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) close(); });
    $('drClose').addEventListener('click', close);
    $('drSkip').addEventListener('click', skip);
    $('drShow').addEventListener('click', showAnswer);
    $('drPrev').addEventListener('click', () => load(idx - 1));
    $('drNext').addEventListener('click', () => load(idx + 1));
  }
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  load(start);
}
function close() {
  token++;
  if (hooks.onClose) setTimeout(hooks.onClose, 0);
  el.classList.add('hidden'); document.body.style.overflow = '';
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
