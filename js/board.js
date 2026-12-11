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
  { id: 'classic', name: 'Classic' }, { id: 'riga', name: 'Riga' }, { id: 'staunton', name: 'Staunton' }, { id: 'merida', name: 'Merida' }, { id: 'chessnut', name: 'Chessnut' },
  { id: 'pirouetti', name: 'Pirouetti' }, { id: 'spatial', name: 'Spatial' }, { id: 'celtic', name: 'Celtic' },
  { id: 'fantasy', name: 'Fantasy' }, { id: 'papercut', name: 'Papercut' }, { id: 'warm', name: 'Warm' },
  { id: 'firi', name: 'Firi' }, { id: 'pixel', name: 'Pixel' }, { id: 'letters', name: 'Letters' },
];
export const ANIMATION = { off: 0, fast: 120, normal: 200, slow: 320 };
export const DEFAULTS = { theme: 'sage', light: '#E8E2D0', dark: '#7E9F8F', pieces: 'classic', coords: true, lastMove: true, dests: true, anim: 'normal', sound: 'off', volume: 0.7 };

const KEY = 'wsc-board';
let prefs = { ...DEFAULTS };
let remoteSave = null, saveTimer = null;
const listeners = new Set();

export function getPrefs() { return { ...prefs }; }
export function onPrefsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setRemoteSave(fn) { remoteSave = fn; }

export function loadLocal() {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) prefs = { ...DEFAULTS, ...p }; } catch (e) { /* ignore */ }
  apply();
  return getPrefs();
}
// From the account (another device's choices)
export function adoptRemote(p) {
  if (!p || typeof p !== 'object') return;
  prefs = { ...DEFAULTS, ...p };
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
  const { light, dark } = colors();
  const root = document.documentElement;
  root.style.setProperty('--board-light', light);
  root.style.setProperty('--board-dark', dark);
  let st = document.getElementById('boardThemeCss');
  if (!st) { st = document.createElement('style'); st.id = 'boardThemeCss'; document.head.appendChild(st); }
  st.textContent = `cg-board{background-color:${light};background-image:url("${boardSvg(light, dark)}")}`;
  let link = document.getElementById('pieceCss');
  if (prefs.pieces === 'classic') { if (link) link.remove(); }
  else {
    if (!link) { link = document.createElement('link'); link.id = 'pieceCss'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `pieces/${prefs.pieces}.css`;
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
  listeners.forEach((fn) => { try { fn(getPrefs()); } catch (e) { console.warn(e); } });
}

/* ---------------- Sounds (made in the browser, nothing to download) ---------------- */
let ac = null;
const audio = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch (e) { return null; } };
function noise(a, dur) { const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = a.createBufferSource(); s.buffer = b; return s; }
function env(a, t, peak, dur) { const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * prefs.volume), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); return g; }
function tock(a, t, freq, q, peak, dur) {
  const n = noise(a, dur + 0.02), f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  n.connect(f).connect(env(a, t, peak, dur)).connect(a.destination); n.start(t); n.stop(t + dur + 0.02);
  const o = a.createOscillator(); o.frequency.setValueAtTime(freq * 0.5, t); o.frequency.exponentialRampToValueAtTime(freq * 0.35, t + dur);
  o.connect(env(a, t, peak * 0.5, dur * 0.8)).connect(a.destination); o.start(t); o.stop(t + dur);
}
function tone(a, t, freq, peak, dur, type = 'sine') { const o = a.createOscillator(); o.type = type; o.frequency.value = freq; o.connect(env(a, t, peak, dur)).connect(a.destination); o.start(t); o.stop(t + dur + 0.02); }
const STYLES = {
  wood: { move: (a, t) => tock(a, t, 900, 3, 0.9, 0.09), capture: (a, t) => { tock(a, t, 700, 2.5, 1, 0.1); tock(a, t + 0.06, 1100, 3, 0.7, 0.08); }, check: (a, t) => { tock(a, t, 900, 3, 0.8, 0.09); tone(a, t + 0.05, 660, 0.25, 0.35); }, correct: (a, t) => { tone(a, t, 523, 0.3, 0.25); tone(a, t + 0.1, 784, 0.3, 0.4); }, wrong: (a, t) => { tone(a, t, 220, 0.25, 0.25, 'triangle'); tone(a, t + 0.08, 196, 0.25, 0.3, 'triangle'); } },
  click: { move: (a, t) => tock(a, t, 2600, 6, 0.7, 0.035), capture: (a, t) => { tock(a, t, 2200, 5, 0.8, 0.04); tock(a, t + 0.045, 3000, 6, 0.6, 0.035); }, check: (a, t) => { tock(a, t, 2600, 6, 0.7, 0.035); tone(a, t + 0.04, 1320, 0.18, 0.15, 'square'); }, correct: (a, t) => { tone(a, t, 880, 0.18, 0.08, 'square'); tone(a, t + 0.09, 1320, 0.18, 0.12, 'square'); }, wrong: (a, t) => tone(a, t, 300, 0.2, 0.18, 'square') },
  chime: { move: (a, t) => tone(a, t, 660, 0.35, 0.3), capture: (a, t) => { tone(a, t, 587, 0.35, 0.3); tone(a, t + 0.07, 880, 0.3, 0.35); }, check: (a, t) => { tone(a, t, 880, 0.35, 0.25); tone(a, t + 0.12, 1175, 0.3, 0.45); }, correct: (a, t) => { tone(a, t, 659, 0.3, 0.25); tone(a, t + 0.1, 880, 0.3, 0.25); tone(a, t + 0.2, 1319, 0.3, 0.5); }, wrong: (a, t) => { tone(a, t, 330, 0.3, 0.35); tone(a, t + 0.12, 294, 0.3, 0.45); } },
};
// kind: move | capture | check | correct | wrong
export function playSound(kind, styleOverride) {
  const style = styleOverride || prefs.sound;
  if (!style || style === 'off' || !STYLES[style]) return;
  const a = audio(); if (!a) return;
  try { STYLES[style][kind](a, a.currentTime + 0.01); } catch (e) { /* ignore */ }
}
// Sound for a chess.js move object
export function soundForMove(mv) { if (!mv) return; playSound(mv.san.includes('+') || mv.san.includes('#') ? 'check' : mv.captured ? 'capture' : 'move'); }
