// Board sounds, built from scratch: each one is a few decaying resonances (like a struck wooden piece)
// plus a tiny noise "click" for the contact. Pure math, so it works in the browser and in Node.

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; }; }

// partials: [freq Hz, amplitude, decay seconds]; noise: { amp, decay, tone (0..1 brightness) }
function strike(buf, sr, at, { partials, noise, gain = 1, pitch = 1 }, seed = 1) {
  const start = Math.floor(at * sr);
  const rand = rng(seed);
  const longest = Math.max(...partials.map((p) => p[2]), noise ? noise.decay : 0) * 7;
  const n = Math.min(buf.length - start, Math.floor(longest * sr));
  let lp = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 0.0008);
    let v = 0;
    for (const [f, a, d] of partials) v += a * Math.exp(-t / d) * Math.sin(2 * Math.PI * f * pitch * t);
    if (noise) {
      const w = rand();
      // one-pole filters: tone 1 = bright (high-passed), 0 = dull (low-passed)
      lp += (w - lp) * (0.15 + 0.5 * (1 - noise.tone));
      const hp = w - prev; prev = w;
      v += noise.amp * Math.exp(-t / noise.decay) * (noise.tone * hp + (1 - noise.tone) * lp);
    }
    buf[start + i] += v * attack * gain;
  }
}

const WOOD = {
  partials: [[205, 0.55, 0.030], [470, 0.42, 0.020], [1080, 0.32, 0.011], [2150, 0.20, 0.006], [3600, 0.10, 0.004]],
  noise: { amp: 0.55, decay: 0.0028, tone: 0.55 },
};
// Soft, muted tap (moves) and a brighter knock (captures)
const TAP = {
  partials: [[290, 0.38, 0.016], [720, 0.5, 0.011], [1320, 0.28, 0.0065], [2450, 0.12, 0.0035]],
  noise: { amp: 0.32, decay: 0.0018, tone: 0.3 },
};
const KNOCK = {
  partials: [[340, 0.3, 0.014], [860, 0.5, 0.010], [1720, 0.36, 0.006], [3300, 0.18, 0.003]],
  noise: { amp: 0.6, decay: 0.0022, tone: 0.65 },
};
const CLICK = {
  partials: [[1450, 0.30, 0.010], [3100, 0.28, 0.006], [5200, 0.16, 0.004]],
  noise: { amp: 0.7, decay: 0.0018, tone: 0.9 },
};
const BELL = (f) => ({ partials: [[f, 0.42, 0.55], [f * 2.76, 0.16, 0.22], [f * 5.4, 0.07, 0.09], [f * 0.5, 0.05, 0.4]], noise: { amp: 0.05, decay: 0.002, tone: 0.8 } });
const MARIMBA = (f) => ({ partials: [[f, 0.5, 0.32], [f * 3.93, 0.14, 0.07], [f * 9.2, 0.05, 0.02]], noise: { amp: 0.12, decay: 0.002, tone: 0.5 } });
const BLOCK = (f) => ({ partials: [[f, 0.4, 0.05], [f * 2.3, 0.22, 0.03], [f * 4.1, 0.1, 0.015]], noise: { amp: 0.25, decay: 0.002, tone: 0.7 } });

const RECIPES = {
  tap: {
    mate: [[0, MARIMBA(523), 0.7, 1], [0.09, MARIMBA(659), 0.7, 1], [0.18, MARIMBA(784), 0.75, 1], [0.3, MARIMBA(1047), 0.85, 1]],
    mated: [[0, MARIMBA(392), 0.7, 1], [0.16, MARIMBA(311), 0.7, 1], [0.34, MARIMBA(262), 0.8, 1]],
    move: [[0, TAP, 1, 1]],
    capture: [[0, KNOCK, 1, 1], [0.011, KNOCK, 0.55, 1.18]],
    check: [[0, TAP, 1, 1.12], [0.05, TAP, 0.45, 1.5]],
    correct: [[0, MARIMBA(784), 0.8, 1], [0.11, MARIMBA(1175), 0.8, 1]],
    wrong: [[0, MARIMBA(330), 0.8, 1], [0.13, MARIMBA(262), 0.8, 1]],
  },
  wood: {
    mate: [[0, MARIMBA(523), 0.7, 1], [0.09, MARIMBA(659), 0.7, 1], [0.18, MARIMBA(784), 0.75, 1], [0.3, MARIMBA(1047), 0.85, 1]],
    mated: [[0, MARIMBA(392), 0.7, 1], [0.16, MARIMBA(311), 0.7, 1], [0.34, MARIMBA(262), 0.8, 1]],
    move: [[0, WOOD, 1, 1]],
    capture: [[0, WOOD, 1.05, 0.88], [0.045, WOOD, 0.6, 1.25]],
    check: [[0, WOOD, 1, 1], [0.07, BLOCK(880), 0.7, 1]],
    correct: [[0, MARIMBA(784), 0.8, 1], [0.11, MARIMBA(1175), 0.8, 1]],
    wrong: [[0, MARIMBA(330), 0.8, 1], [0.13, MARIMBA(262), 0.8, 1]],
  },
  click: {
    mate: [[0, BLOCK(523), 0.7, 1], [0.09, BLOCK(659), 0.7, 1], [0.18, BLOCK(784), 0.75, 1], [0.3, BLOCK(1047), 0.85, 1]],
    mated: [[0, BLOCK(392), 0.7, 1], [0.16, BLOCK(311), 0.7, 1], [0.34, BLOCK(262), 0.8, 1]],
    move: [[0, CLICK, 1, 1]],
    capture: [[0, CLICK, 1, 0.85], [0.04, CLICK, 0.7, 1.15]],
    check: [[0, CLICK, 1, 1], [0.06, BLOCK(1320), 0.5, 1]],
    correct: [[0, BLOCK(1046), 0.7, 1], [0.08, BLOCK(1568), 0.7, 1]],
    wrong: [[0, BLOCK(392), 0.7, 1], [0.1, BLOCK(330), 0.7, 1]],
  },
  chime: {
    mate: [[0, BELL(523), 0.7, 1], [0.09, BELL(659), 0.7, 1], [0.18, BELL(784), 0.75, 1], [0.3, BELL(1047), 0.85, 1]],
    mated: [[0, BELL(392), 0.7, 1], [0.16, BELL(311), 0.7, 1], [0.34, BELL(262), 0.8, 1]],
    move: [[0, BELL(660), 0.7, 1]],
    capture: [[0, BELL(587), 0.7, 1], [0.06, BELL(880), 0.5, 1]],
    check: [[0, BELL(880), 0.7, 1], [0.1, BELL(1175), 0.6, 1]],
    correct: [[0, BELL(659), 0.6, 1], [0.1, BELL(880), 0.6, 1], [0.2, BELL(1319), 0.6, 1]],
    wrong: [[0, BELL(330), 0.6, 1], [0.12, BELL(294), 0.6, 1]],
  },
};
// A new position being set up: a quick, soft clatter of pieces
const SHUFFLE_AT = [0, 0.04, 0.075, 0.12, 0.16, 0.205, 0.255], SHUFFLE_G = [0.55, 0.4, 0.6, 0.35, 0.5, 0.32, 0.22], SHUFFLE_P = [1.04, 0.9, 1.13, 0.97, 1.21, 0.88, 1.07];
const shuffle = (voice) => SHUFFLE_AT.map((at, i) => [at, voice, SHUFFLE_G[i], SHUFFLE_P[i]]);
RECIPES.tap.shuffle = shuffle(TAP); RECIPES.wood.shuffle = shuffle(WOOD); RECIPES.click.shuffle = shuffle(CLICK); RECIPES.chime.shuffle = shuffle(TAP);
export const SOUND_STYLES = Object.keys(RECIPES);

export function renderSound(style, kind, sr = 44100) {
  const recipe = RECIPES[style] && RECIPES[style][kind];
  if (!recipe) return null;
  const len = Math.ceil(sr * (Math.max(...recipe.map((r) => r[0])) + 1.2));
  const buf = new Float32Array(len);
  recipe.forEach(([at, voice, gain, pitch], k) => strike(buf, sr, at, { ...voice, gain, pitch }, 7 + k * 13));
  // normalise and trim the silent tail
  let peak = 0, last = 0;
  for (let i = 0; i < len; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; if (a > 0.0005) last = i; }
  const out = buf.subarray(0, Math.min(len, last + Math.floor(sr * 0.02)));
  const level = { move: style === 'tap' ? 0.5 : 0.55, capture: 0.65, check: 0.6, correct: 0.45, wrong: 0.45, shuffle: 0.38 }[kind] || 0.5;
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= level / peak;
  for (let i = 0; i < 64 && i < out.length; i++) out[out.length - 1 - i] *= i / 64; // no click at the end
  return out;
}
