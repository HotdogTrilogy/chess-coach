import { renderSound } from './synth.js?v=20261212201129';
import { haptic, setHaptics } from './haptics.js?v=20261212201129';

// Board look and feel: colors, piece style, details (coordinates, highlights, legal-move dots,
// animation) and sounds. Settings live in this browser and, when signed in, in the account.

export const THEMES = [
  { id: 'sage', name: 'Sage', light: '#E8E2D0', dark: '#7E9F8F' },
  { id: 'sand', name: 'Sand', light: '#F1E4C9', dark: '#C49A6C' },
  { id: 'walnut', name: 'Walnut', light: '#E7CFA9', dark: '#8B5E3C' },
  { id: 'ocean', name: 'Ocean', light: '#DCE7EC', dark: '#5E8CA0' },
  { id: 'slate', name: 'Slate', light: '#E3E6EA', dark: '#7C8794' },
  { id: 'plum', name: 'Plum', light: '#EDE2EE', dark: '#8C6A92' },
  { id: 'rose', name: 'Rose', light: '#F3E1DD', dark: '#B9787A' },
  { id: 'midnight', name: 'Midnight', light: '#A9B4C2', dark: '#4D5B6E' },
  { id: 'mint', name: 'Mint', light: '#E4F0E6', dark: '#8DB596' },
  { id: 'coral', name: 'Coral', light: '#F6E5D7', dark: '#D58A6A' },
  { id: 'graphite', name: 'Graphite', light: '#C9CDD1', dark: '#5F666D' },
  { id: 'honey', name: 'Honey', light: '#F5E8C7', dark: '#D4A949' },
];
export const PIECE_SETS = [
  { id: 'classic', name: 'Classic' }, { id: 'coach', name: 'Coach' }, { id: 'tournament', name: 'Tournament' }, { id: 'riga', name: 'Riga' }, { id: 'staunton', name: 'Staunton' }, { id: 'merida', name: 'Merida' }, { id: 'chessnut', name: 'Chessnut' },
  { id: 'pirouetti', name: 'Pirouetti' }, { id: 'spatial', name: 'Spatial' }, { id: 'celtic', name: 'Celtic' },
  { id: 'fantasy', name: 'Fantasy' }, { id: 'papercut', name: 'Papercut' }, { id: 'warm', name: 'Warm' },
  { id: 'firi', name: 'Firi' }, { id: 'pixel', name: 'Pixel' }, { id: 'letters', name: 'Letters' },
];
export const ANIMATION = { off: 0, fast: 120, normal: 200, slow: 320 };
export const DEFAULTS = { theme: 'sage', light: '#E8E2D0', dark: '#7E9F8F', pieces: 'classic', coords: true, lastMove: true, dests: true, anim: 'normal', sound: 'tap', volume: 0.7, muted: false, haptics: true, annot: { normal: '#3f9b4a', shift: '#d24b3e', alt: '#3b78d1', ctrl: '#e5a42b' }, v: 5 };

const KEY = 'wsc-board';
// Settings saved before the new sounds had sound off by default: switch those to the new Wood sound once
// (v3: the new Tap sound replaces the automatic Wood default)
// (v4: the new Coach pieces replaced Classic as the default, once; v5: Classic is the default again, so undo that switch)
const migrate = (p) => {
  if (!p) return p;
  if (!p.v) p = { ...p, sound: p.sound === 'off' ? 'tap' : p.sound, v: 3 };
  else if (p.v === 2) p = { ...p, sound: p.sound === 'wood' ? 'tap' : p.sound, v: 3 };
  if (p.v === 3) p = { ...p, v: 4 };
  if (p.v === 4) p = { ...p, pieces: !p.pieces || p.pieces === 'coach' ? 'classic' : p.pieces, v: 5 };
  return p;
};
let prefs = { ...DEFAULTS };
let remoteSave = null, saveTimer = null;
const listeners = new Set();

export function getPrefs() { return { ...prefs }; }
export function onPrefsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setRemoteSave(fn) { remoteSave = fn; }

export function loadLocal() {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) prefs = { ...DEFAULTS, ...migrate(p) }; } catch (e) { /* ignore */ }
  apply();
  return getPrefs();
}
// From the account (another device's choices)
export function adoptRemote(p) {
  if (!p || typeof p !== 'object') return;
  prefs = { ...DEFAULTS, ...migrate(p) };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
  apply();
}
export function update(patch) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
  apply();
  if (remoteSave) { clearTimeout(saveTimer); saveTimer = setTimeout(() => remoteSave(getPrefs()).catch((e) => console.warn('Could not save board settings to your account', e)), 800); }
}
export function reset() { update({ ...DEFAULTS }); }

export function colors(p = prefs) {
  if (p.theme === 'custom') return { light: p.light || DEFAULTS.light, dark: p.dark || DEFAULTS.dark };
  const t = THEMES.find((x) => x.id === p.theme) || THEMES[0];
  return { light: t.light, dark: t.dark };
}
export function boardSvg(light, dark) {
  let r = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) r += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${r}</g></svg>`)}`;
}

// Chessground settings that depend on the preferences
export function cgOptions(p = prefs) {
  const ms = ANIMATION[p.anim] ?? 200;
  return {
    coordinates: !!p.coords,
    highlight: { lastMove: !!p.lastMove, check: true },
    movable: { showDests: !!p.dests },
    animation: { enabled: ms > 0, duration: ms },
  };
}

function apply() {
  setHaptics(prefs.haptics !== false);
  const { light, dark } = colors();
  const root = document.documentElement;
  root.style.setProperty('--board-light', light);
  root.style.setProperty('--board-dark', dark);
  const an = { ...DEFAULTS.annot, ...(prefs.annot || {}) };
  for (const k in an) root.style.setProperty('--mk-' + k, an[k]);
  let st = document.getElementById('boardThemeCss');
  if (!st) { st = document.createElement('style'); st.id = 'boardThemeCss'; document.head.appendChild(st); }
  st.textContent = `cg-board{background-color:${light};background-image:url("${boardSvg(light, dark)}")}`;
  let link = document.getElementById('pieceCss');
  if (prefs.pieces === 'classic') { if (link) link.remove(); }
  else {
    if (!link) { link = document.createElement('link'); link.id = 'pieceCss'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `pieces/${prefs.pieces}.css${prefs.pieces === "coach" ? "?v=2" : ""}`;
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
  listeners.forEach((fn) => { try { fn(getPrefs()); } catch (e) { console.warn(e); } });
}

/* ---------------- Sounds (made in the browser from synth.js, nothing to download) ---------------- */
let ac = null;
const buffers = new Map();
const audio = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch (e) { return null; } };
function bufferFor(a, style, kind) {
  const key = style + ':' + kind;
  if (!buffers.has(key)) {
    const data = renderSound(style, kind, a.sampleRate);
    if (!data) return null;
    const b = a.createBuffer(1, data.length, a.sampleRate); b.copyToChannel(data, 0); buffers.set(key, b);
  }
  return buffers.get(key);
}
// kind: move | capture | check | correct | wrong
export function playSound(kind, styleOverride) {
  if (!styleOverride) { if (kind === 'correct') haptic('success'); else if (kind === 'wrong') haptic('error'); }
  const style = styleOverride || prefs.sound;
  if (!style || style === 'off' || (prefs.muted && !styleOverride)) return;
  const a = audio(); if (!a) return;
  try {
    const b = bufferFor(a, style, kind); if (!b) return;
    const src = a.createBufferSource(); src.buffer = b;
    const g = a.createGain(); g.gain.value = prefs.volume;
    src.connect(g).connect(a.destination); src.start();
  } catch (e) { /* ignore */ }
}
// Sound for a chess.js move object
export function soundForMove(mv, mine = false) { if (!mv) return; if (mine) haptic('tap'); playSound(mv.san.includes('+') || mv.san.includes('#') ? 'check' : mv.captured ? 'capture' : 'move'); }
