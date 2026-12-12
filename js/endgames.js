// Endgame practice: positions from your games where you let a winning endgame slip (or lost a drawn one).
// You play it out against the engine; stay on track until it's won (or held) to count it as converted.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { cgOptions, soundForMove, playSound } from './board.js?v=20261212110044';
import { winPctWhite } from './analyze.js?v=20261212110044';

const WIN_KEEP = 70, WIN_DONE = 97, DRAW_KEEP = 30, DRAW_MOVES = 15;
let lastBest = null, el = null, cg = null, list = [], idx = 0, hooks = {}, chess = null, busy = false, token = 0, lastFocus = null, myMoves = 0, over = false, history = [];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uci = (m) => m.from + m.to + (m.promotion || '');

function dests() { const d = new Map(); for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); } return d; }
const item = () => list[idx];
const myColor = () => (item().color === 'w' ? 'white' : 'black');
const pov = (ev) => (item().color === 'w' ? winPctWhite(ev) : 100 - winPctWhite(ev));
const fmt = (ev) => {
  if (ev.mate !== undefined && ev.mate !== null) { const m = item().color === 'w' ? ev.mate : -ev.mate; return (m > 0 ? '' : '−') + 'M' + Math.abs(m); }
  const v = (item().color === 'w' ? ev.cp : -ev.cp) / 100; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
};
function say(html, kind = '') { const f = $('egMsg'); f.innerHTML = html; f.className = 'feedback ' + kind; }
function sync(lastMove) {
  const mine = !over && !busy && chess.turn() === item().color;
  const cfg = { fen: chess.fen(), turnColor: chess.turn() === 'w' ? 'white' : 'black', check: chess.inCheck(), movable: { color: mine ? myColor() : undefined, dests: mine ? dests() : new Map() } };
  if (lastMove) cfg.lastMove = lastMove;
  cg.set(cfg);
  $('egBack').disabled = !history.length || busy;
  $('egCount').textContent = `Endgame ${idx + 1} of ${list.length}${list.filter((d) => d.solved).length ? ` · ${list.filter((d) => d.solved).length} converted` : ''}`;
  $('egPrev').disabled = idx === 0; $('egNext').disabled = idx === list.length - 1;
  $('egProgress').textContent = item().goal === 'win' ? (myMoves ? `Your moves: ${myMoves}` : '') : `Moves held: ${myMoves} of ${DRAW_MOVES}`;
}
const goalText = (d) => d.goal === 'win'
  ? `You were winning here (${esc(d.evalText)}) against ${esc(d.opponent)}, but the game ended in a ${d.outcome === 'loss' ? 'loss' : 'draw'}. <b>Win it against the engine.</b>`
  : `This endgame was holdable (${esc(d.evalText)}) against ${esc(d.opponent)}, but you lost it. <b>Hold the draw against the engine</b> for ${DRAW_MOVES} moves.`;

function load(i) {
  idx = Math.max(0, Math.min(list.length - 1, i)); token++; busy = false; over = false; myMoves = 0; history = [];
  const d = item();
  chess = new Chess(d.fen);
  const look = cgOptions();
  const cfg = { ...look, fen: chess.fen(), orientation: myColor(), turnColor: chess.turn() === 'w' ? 'white' : 'black', lastMove: undefined, check: chess.inCheck(),
    movable: { ...look.movable, free: false, color: undefined, dests: new Map(), events: { after: onMove } }, drawable: { enabled: false, visible: true } };
  if (!cg) cg = Chessground($('egBoard'), cfg); else cg.set(cfg);
  setTimeout(() => cg.redrawAll(), 30);
  $('egTitle').textContent = d.goal === 'win' ? 'Convert the win' : 'Hold the draw';
  $('egRetry').classList.add('hidden');
  say(goalText(d) + `<br><span class="small muted">Move ${d.moveNo}${d.date ? ' · ' + esc(d.date) : ''}${d.link ? ` · <a href="${esc(d.link)}" target="_blank" rel="noopener">game ↗</a>` : ''}</span>`);
  sync();
}

function finish(ok, html) {
  over = true; busy = false;
  say(html, ok ? 'ok' : 'bad');
  playSound(ok ? 'correct' : 'wrong');
  $('egRetry').classList.remove('hidden');
  const d = item();
  if (ok && !d.solved) { d.solved = true; if (hooks.onResult) hooks.onResult(d, 'converted'); }
  else if (!ok && !d.reported && !d.solved) { d.reported = true; if (hooks.onResult) hooks.onResult(d, 'missed'); }
  sync();
}

async function onMove(orig, dest) {
  if (busy || over) return;
  const before = chess.fen();
  let mv = null;
  try { mv = chess.move({ from: orig, to: dest, promotion: 'q' }); } catch (e) { /* illegal */ }
  if (!mv) { sync(); return; }
  history.push(before);
  myMoves++; soundForMove(mv, true); busy = true; sync([mv.from, mv.to]);
  const d = item(), t = token;
  if (chess.isCheckmate()) return finish(true, `✓ <b>${esc(mv.san)}</b> is checkmate. Converted!`);
  if (chess.isGameOver()) return d.goal === 'win' ? finish(false, `${esc(mv.san)} ends it in a draw. The win slipped away. Try again.`) : finish(true, `✓ Draw. You held it!`);
  say('Checking…');
  let ev;
  try { ev = await hooks.engine(chess.fen(), 500); } catch (e) { if (t === token) { busy = false; say("The engine isn't ready. Try your move again in a moment.", 'bad'); chess = new Chess(history.pop()); myMoves--; sync(); } return; }
  if (t !== token) return;
  const w = pov(ev);
  if (d.goal === 'win' && w < WIN_KEEP) return finish(false, `<b>${esc(mv.san)}</b> lets it slip: the engine now rates it ${fmt(ev)}. Take back the move or try again.`);
  if (d.goal === 'draw' && w < DRAW_KEEP) return finish(false, `<b>${esc(mv.san)}</b> loses: the engine now rates it ${fmt(ev)}. Take back the move or try again.`);
  if (d.goal === 'win' && w >= WIN_DONE && myMoves >= 3) return finish(true, `✓ Converted! After <b>${esc(mv.san)}</b> the engine rates it ${fmt(ev)}. The rest is technique.`);
  if (d.goal === 'draw' && myMoves >= DRAW_MOVES) return finish(true, `✓ Held for ${DRAW_MOVES} moves (${fmt(ev)}). That's a draw.`);
  // the engine replies with its best move
  const reply = ev.best || (ev.pv && ev.pv[0]);
  let rm = null;
  if (reply) try { rm = chess.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] || 'q' }); } catch (e) { /* no reply */ }
  await new Promise((r) => setTimeout(r, 250));
  if (t !== token) return;
  busy = false;
  if (rm) { soundForMove(rm); sync([rm.from, rm.to]); }
  if (chess.isCheckmate()) return finish(false, 'Checkmate. The engine got you. Try again.');
  if (chess.isGameOver()) return d.goal === 'win' ? finish(false, 'Draw. The win slipped away. Try again.') : finish(true, '✓ Draw. You held it!');
  say(`${d.goal === 'win' ? 'Still winning' : 'Still holding'} (${fmt(ev)}). Your move.`);
  sync();
}
function takeBack() {
  if (!history.length || busy) return;
  token++;
  chess = new Chess(history.pop()); // back to just before your last move
  myMoves = Math.max(0, myMoves - 1); over = false;
  $('egRetry').classList.add('hidden');
  say('Took it back. Your move.');
  sync();
}
async function hint() {
  if (busy || over || chess.turn() !== item().color) return;
  const t = token; busy = true; sync(); say('Thinking…');
  try {
    const ev = await hooks.engine(chess.fen(), 700);
    if (t !== token) return;
    busy = false;
    const b = ev.best; lastBest = b;
    if (b) { cg.setAutoShapes([{ orig: b.slice(0, 2), dest: b.slice(2, 4), brush: 'green' }]); setTimeout(() => cg.setAutoShapes([]), 2500); }
    say(`Try the green arrow (${fmt(ev)}).`);
  } catch (e) { busy = false; say("The engine isn't ready yet.", 'bad'); }
  sync();
}

// items: [{ fen, color, goal: 'win'|'draw', evalText, opponent, moveNo, date, link, outcome, solved }]
// opts: engine(fen, ms) -> {cp|mate (White's view), best, pv}; onResult(item, 'converted'|'missed'); onClose()
export function openEndgames(items, start = 0, opts = {}) {
  if (!items.length) return;
  hooks = opts;
  list = items.map((d) => ({ ...d, reported: false })); lastFocus = document.activeElement;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop drill-backdrop';
    el.innerHTML = `<div class="bs-panel drill-panel" role="dialog" aria-modal="true" aria-labelledby="egTitle">
      <div class="bs-head"><div><h2 id="egTitle">Endgame practice</h2><p class="small muted" id="egCount" style="margin:2px 0 0"></p></div><button type="button" class="btn ghost" id="egClose" style="padding:7px 14px">Done</button></div>
      <div class="drill-grid">
        <div class="board drill-board" id="egBoard"></div>
        <div class="drill-side">
          <div class="feedback" id="egMsg"></div>
          <p class="small muted" id="egProgress" style="margin:0"></p>
          <div class="actions">
            <button type="button" class="btn secondary" id="egHint">Hint</button>
            <button type="button" class="btn secondary" id="egBack">Take back</button>
            <button type="button" class="btn hidden" id="egRetry">Start over</button>
          </div>
          <div class="pz-pager">
            <button type="button" class="btn ghost" id="egPrev">◀ Previous</button>
            <button type="button" class="btn" id="egNext">Next endgame ▶</button>
          </div>
          <p class="small muted">The engine plays the other side at full strength. Keep the advantage until it's clearly won (or hold the draw) to mark it converted.</p>
        </div>
      </div>
    </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) close(); });
    $('egClose').addEventListener('click', close);
    $('egHint').addEventListener('click', hint);
    $('egBack').addEventListener('click', takeBack);
    $('egRetry').addEventListener('click', () => load(idx));
    $('egPrev').addEventListener('click', () => load(idx - 1));
    $('egNext').addEventListener('click', () => load(idx + 1));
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
export const _test = { state: () => ({ fen: chess && chess.fen(), myMoves, over, busy, lastBest }) };
