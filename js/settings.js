// "Board and pieces" settings panel with a live preview board.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { haptic, hapticsSupported } from './haptics.js?v=20261212102804';
import { THEMES, PIECE_SETS, ANIMATION, DEFAULTS, getPrefs, update, reset, cgOptions, onPrefsChange, playSound, soundForMove, colors } from './board.js?v=20261212102804';

const PREVIEW_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R b KQkq - 2 5';
let el = null, cg = null, chess = null, unsub = null, lastFocus = null;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function dests() {
  const d = new Map();
  for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); }
  return d;
}
function previewConfig() {
  const turn = chess.turn() === 'w' ? 'white' : 'black';
  const o = cgOptions();
  return { ...o, fen: chess.fen(), turnColor: turn, check: chess.inCheck(), movable: { ...o.movable, free: false, color: 'both', dests: dests(), events: { after: onMove } } };
}
function onMove(from, to) {
  let mv = null;
  try { mv = chess.move({ from, to, promotion: 'q' }); } catch (e) { /* illegal */ }
  if (!mv) { cg.set(previewConfig()); return; }
  soundForMove(mv);
  if (chess.isGameOver()) chess = new Chess(PREVIEW_FEN);
  cg.set(previewConfig());
}

function sectionHtml() {
  const p = getPrefs();
  const c = colors(p);
  return `
  <div class="bs-section"><h3>Board colors</h3>
    <div class="swatches">${THEMES.map((t) => `<button type="button" class="swatch ${p.theme === t.id ? 'on' : ''}" data-theme="${t.id}" aria-label="${t.name} board" aria-pressed="${p.theme === t.id}"><span class="mini"><i style="background:${t.light}"></i><i style="background:${t.dark}"></i><i style="background:${t.dark}"></i><i style="background:${t.light}"></i></span>${t.name}</button>`).join('')}
      <button type="button" class="swatch ${p.theme === 'custom' ? 'on' : ''}" data-theme="custom" aria-label="Custom colors" aria-pressed="${p.theme === 'custom'}"><span class="mini"><i style="background:${c.light}"></i><i style="background:${c.dark}"></i><i style="background:${c.dark}"></i><i style="background:${c.light}"></i></span>Custom</button>
    </div>
    <div class="custom-colors ${p.theme === 'custom' ? '' : 'hidden'}" id="bsCustom">
      <label>Light <input type="color" id="bsLight" value="${c.light}"></label>
      <label>Dark <input type="color" id="bsDark" value="${c.dark}"></label>
    </div>
  </div>
  <div class="bs-section"><h3>Pieces</h3>
    <div class="pieceopts">${PIECE_SETS.map((s) => `<button type="button" class="pieceopt ${p.pieces === s.id ? 'on' : ''}" data-pieces="${s.id}" aria-pressed="${p.pieces === s.id}"><span class="imgs"><img src="pieces/${s.id}/wN.svg" alt=""><img src="pieces/${s.id}/bK.svg" alt=""></span>${s.name}</button>`).join('')}</div>
  </div>
  <div class="bs-section"><h3>Board details</h3>
    ${[['coords', 'Show coordinates'], ['lastMove', 'Highlight the last move'], ['dests', 'Show legal moves']].map(([k, l]) => `<label class="toggle"><span>${l}</span><span class="switch"><input type="checkbox" data-flag="${k}" ${p[k] ? 'checked' : ''}><span></span></span></label>`).join('')}
    <div class="toggle"><span>Piece animation</span><div class="seg small" role="group" aria-label="Piece animation">${Object.keys(ANIMATION).map((a) => `<button type="button" data-anim="${a}" class="${p.anim === a ? 'on' : ''}">${a[0].toUpperCase() + a.slice(1)}</button>`).join('')}</div></div>
  </div>
  <div class="bs-section"><h3>Right-click marks &amp; arrows</h3>
    <p class="small muted" style="margin:0 0 6px">Right-click a square to highlight it, or right-click and drag to draw an arrow. Hold a key while you right-click for another color.</p>
    ${[['normal', 'Right-click'], ['shift', 'Shift + right-click'], ['alt', 'Alt + right-click (Option on a Mac)'], ['ctrl', 'Ctrl + right-click (⌘ on a Mac)']].map(([k, l]) => `<label class="toggle"><span>${l}</span><input type="color" class="annot-color" data-annot="${k}" value="${(p.annot && p.annot[k]) || DEFAULTS.annot[k]}" aria-label="${l} color"></label>`).join('')}
  </div>
  <div class="bs-section"><h3>Sounds</h3>
    ${hapticsSupported() ? `<div class="toggle"><span>Vibration on moves and puzzle results</span><div class="seg small" role="group" aria-label="Vibration"><button type="button" data-hap="1" class="${p.haptics !== false ? 'on' : ''}">On</button><button type="button" data-hap="0" class="${p.haptics === false ? 'on' : ''}">Off</button></div><button type="button" class="btn ghost" id="bsHapTest" style="padding:5px 10px;font-size:13px">Test</button></div>` : ''}
    <div class="toggle"><span>Sound style</span><div class="seg small" role="group" aria-label="Sound style">${['off', 'tap', 'wood', 'click', 'chime'].map((s) => `<button type="button" data-sound="${s}" class="${p.sound === s ? 'on' : ''}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div></div>
    <div class="toggle ${p.sound === 'off' ? 'hidden' : ''}" id="bsVolRow"><span>Volume</span><span style="display:flex;align-items:center;gap:8px"><input type="range" min="0" max="100" step="5" value="${Math.round(p.volume * 100)}" id="bsVol" aria-label="Volume" style="width:130px"><button type="button" class="btn ghost" id="bsTest" style="padding:5px 10px;font-size:13px">Test</button></span></div>
  </div>`;
}

function bindControls() {
  el.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.theme;
    if (id === 'custom') { const c = colors(); update({ theme: 'custom', light: c.light, dark: c.dark }); }
    else update({ theme: id });
    rerender();
  }));
  const lt = $('bsLight'), dk = $('bsDark');
  if (lt) lt.addEventListener('input', () => update({ theme: 'custom', light: lt.value }));
  if (dk) dk.addEventListener('input', () => update({ theme: 'custom', dark: dk.value }));
  el.querySelectorAll('[data-pieces]').forEach((b) => b.addEventListener('click', () => { update({ pieces: b.dataset.pieces }); rerender(); }));
  el.querySelectorAll('[data-flag]').forEach((i) => i.addEventListener('change', () => update({ [i.dataset.flag]: i.checked })));
  el.querySelectorAll('[data-anim]').forEach((b) => b.addEventListener('click', () => { update({ anim: b.dataset.anim }); rerender(); }));
  const ht = el.querySelector('#bsHapTest'); if (ht) ht.addEventListener('click', () => haptic('tap'));
  el.querySelectorAll('[data-hap]').forEach((b) => b.addEventListener('click', () => { update({ haptics: b.dataset.hap === '1' }); rerender(); if (b.dataset.hap === '1') haptic('success'); }));
  el.querySelectorAll('[data-sound]').forEach((b) => b.addEventListener('click', () => { update({ sound: b.dataset.sound, muted: false }); rerender(); if (b.dataset.sound !== 'off') playSound('move'); }));
  el.querySelectorAll('[data-annot]').forEach((i) => i.addEventListener('input', () => update({ annot: { ...DEFAULTS.annot, ...(getPrefs().annot || {}), [i.dataset.annot]: i.value } })));
  const vol = $('bsVol');
  if (vol) vol.addEventListener('change', () => { update({ volume: vol.value / 100 }); playSound('move'); });
  const test = $('bsTest');
  if (test) test.addEventListener('click', () => { playSound('move'); setTimeout(() => playSound('capture'), 350); setTimeout(() => playSound('check'), 800); });
}
function rerender() {
  const body = $('bsBody'); const y = body.scrollTop;
  body.innerHTML = sectionHtml(); bindControls(); body.scrollTop = y;
}

export function openBoardSettings() {
  lastFocus = document.activeElement;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop';
    el.innerHTML = `<div class="bs-panel" role="dialog" aria-modal="true" aria-labelledby="bsTitle">
      <div class="bs-head"><h2 id="bsTitle">Board and pieces</h2><button type="button" class="btn ghost" id="bsClose" style="padding:7px 14px">Done</button></div>
      <div class="bs-grid">
        <div class="bs-preview"><div class="board" id="bsBoard"></div><p class="small muted" style="margin-top:8px;text-align:center">Try moving pieces to preview your settings.</p></div>
        <div id="bsBody"></div>
      </div>
      <div class="bs-foot"><button type="button" class="linkbtn" id="bsReset">Reset to defaults</button><a class="small muted" href="https://github.com/HotdogTrilogy/chess-coach/blob/main/pieces/LICENSES.md" target="_blank" rel="noopener">Piece set credits</a></div>
    </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) closeBoardSettings(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) closeBoardSettings(); });
    $('bsClose').addEventListener('click', closeBoardSettings);
    $('bsReset').addEventListener('click', () => { reset(); rerender(); });
  }
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  chess = new Chess(PREVIEW_FEN);
  rerender();
  const cfg = { ...previewConfig(), orientation: 'white', lastMove: ['g1', 'f3'], drawable: { enabled: false } };
  if (!cg) cg = Chessground($('bsBoard'), cfg); else { cg.set(cfg); }
  setTimeout(() => cg.redrawAll(), 30);
  unsub = onPrefsChange(() => { if (cg) { cg.set(cgOptions()); cg.redrawAll(); } });
  $('bsClose').focus();
}
export function closeBoardSettings() {
  if (!el) return;
  el.classList.add('hidden');
  document.body.style.overflow = '';
  if (unsub) { unsub(); unsub = null; }
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
