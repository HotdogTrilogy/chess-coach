// Share a puzzle: everything needed to play one puzzle is packed into the link (#pz=...),
// so a friend can open it without an account. No names or game links are included.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { cgOptions, soundForMove, playSound } from './board.js?v=20261212101225';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
const toMove = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { return null; } };

// p: a puzzle object from the report
export function shareLink(p, label = '') {
  const d = { v: 1, f: p.fen, b: p.best, l: (p.pv || [p.best]).slice(0, 8), t: label || undefined, m: p.mateIn || undefined };
  if (p.priorFen && p.prior && p.prior.length) {
    // just the opponent's last move, so the puzzle opens with it
    const c = new Chess(p.priorFen);
    for (const u of p.prior.slice(0, -1)) if (!toMove(c, u)) break;
    if (c.fen().split(' ').slice(0, 4).join(' ') !== p.fen.split(' ').slice(0, 4).join(' ')) { d.pf = c.fen(); d.o = p.prior[p.prior.length - 1]; }
  }
  return location.origin + location.pathname + '#pz=' + enc(d);
}

export function sharedFromUrl() {
  const m = location.hash.match(/^#pz=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try { const d = dec(m[1]); new Chess(d.f); return d.f && d.b ? d : null; } catch (e) { return null; }
}

let el = null, cg = null, chess = null, d = null, done = false, tries = 0;
const color = () => (chess.turn() === 'w' ? 'white' : 'black');
function dests() { const r = new Map(); for (const m of chess.moves({ verbose: true })) { if (!r.has(m.from)) r.set(m.from, []); r.get(m.from).push(m.to); } return r; }
function say(html, kind = '') { const f = $('shMsg'); f.innerHTML = html; f.className = 'feedback ' + kind; }
function sync(lm) {
  const cfg = { fen: chess.fen(), turnColor: color(), check: chess.inCheck(), movable: { color: done ? undefined : d.side, dests: done ? new Map() : dests() } };
  if (lm) cfg.lastMove = lm;
  cg.set(cfg);
}
function onMove(orig, dest) {
  const before = chess.fen();
  const mv = toMove(chess, orig + dest);
  if (!mv) { sync(); return; }
  const u = mv.from + mv.to + (mv.promotion || '');
  if (u === d.b || (d.b.length === 4 && u.slice(0, 4) === d.b) || chess.isCheckmate()) {
    done = true; soundForMove(mv, true); playSound('correct'); sync([mv.from, mv.to]);
    say(`✓ <b>${esc(mv.san)}</b>${chess.isCheckmate() ? ' is checkmate!' : '. That\'s it!'}${tries ? '' : ' First try.'}`, 'ok');
    $('shLine').classList.toggle('hidden', !(d.l && d.l.length > 1));
    $('shHint').classList.add('hidden'); $('shShow').classList.add('hidden');
    return;
  }
  tries++; playSound('wrong');
  chess = new Chess(before);
  say(`<b>${esc(mv.san)}</b> isn't it. Try again.`, 'bad');
  sync();
}
function showLine() {
  $('shLine').classList.add('hidden');
  const line = d.l.slice(1); let i = 0;
  const step = () => {
    if (i >= line.length) { say('That\'s the whole line.', 'ok'); return; }
    const mv = toMove(chess, line[i++]); if (!mv) return;
    soundForMove(mv); sync([mv.from, mv.to]); setTimeout(step, 700);
  };
  step();
}
export function openShared(data, { onClose } = {}) {
  d = data; done = false; tries = 0;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop drill-backdrop share-backdrop';
    el.innerHTML = `<div class="bs-panel drill-panel" role="dialog" aria-modal="true" aria-labelledby="shTitle">
      <div class="bs-head"><div><h2 id="shTitle">A puzzle for you</h2><p class="small muted" id="shSub" style="margin:2px 0 0"></p></div><button type="button" class="btn ghost" id="shClose" style="padding:7px 14px">Close</button></div>
      <div class="drill-grid">
        <div class="board drill-board" id="shBoard"></div>
        <div class="drill-side">
          <div class="feedback" id="shMsg"></div>
          <div class="actions">
            <button type="button" class="btn secondary" id="shHint">Hint</button>
            <button type="button" class="btn secondary" id="shShow">Show answer</button>
            <button type="button" class="btn hidden" id="shLine">Play the full line</button>
          </div>
          <div class="share-cta"><b>Chess Coach</b> finds the mistakes you keep making in your own Chess.com and Lichess games and turns them into puzzles like this one. It's free.<br><button type="button" class="btn" id="shTry">Try it with your games</button></div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(el);
    const close = () => { el.classList.add('hidden'); document.body.style.overflow = ''; history.replaceState(null, '', location.pathname + location.search); if (onClose) onClose(); };
    $('shClose').addEventListener('click', close); $('shTry').addEventListener('click', close);
    $('shHint').addEventListener('click', () => { const sq = d.b.slice(0, 2); cg.set({ highlight: { custom: new Map([[sq, 'mk-normal']]) } }); say('Look at the highlighted piece.'); });
    $('shShow').addEventListener('click', () => {
      const mv = toMove(chess, d.b); if (!mv) return;
      done = true; soundForMove(mv); sync([mv.from, mv.to]);
      say(`The answer is <b>${esc(mv.san)}</b>.`); $('shHint').classList.add('hidden'); $('shShow').classList.add('hidden');
      $('shLine').classList.toggle('hidden', !(d.l && d.l.length > 1));
    });
    $('shLine').addEventListener('click', showLine);
  }
  ['shHint', 'shShow'].forEach((id) => $(id).classList.remove('hidden')); $('shLine').classList.add('hidden');
  el.classList.remove('hidden'); document.body.style.overflow = 'hidden';
  chess = new Chess(d.pf || d.f);
  d.side = new Chess(d.f).turn() === 'w' ? 'white' : 'black';
  const look = cgOptions();
  const cfg = { ...look, fen: chess.fen(), orientation: d.side, turnColor: color(), movable: { ...look.movable, free: false, color: undefined, dests: new Map(), events: { after: onMove } }, drawable: { enabled: false, visible: false }, highlight: { ...look.highlight, custom: new Map() } };
  if (!cg) cg = Chessground($('shBoard'), cfg); else cg.set(cfg);
  setTimeout(() => cg.redrawAll(), 30);
  $('shSub').textContent = (d.t ? d.t + ' · ' : '') + 'from a real game';
  say(`<b>${d.side === 'white' ? 'White' : 'Black'} to move.</b> ${d.m ? `There's a mate in ${d.m}.` : 'Find the strongest move.'}`);
  if (d.o) setTimeout(() => { const mv = toMove(chess, d.o); if (mv) { soundForMove(mv); } chess = new Chess(d.f); sync(mv ? [mv.from, mv.to] : undefined); }, 700);
  else sync();
}
