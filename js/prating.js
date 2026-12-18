// Your puzzle rating: Glicko-2 (the system Lichess uses for puzzles). Each first try at a puzzle moves it,
// by more while it's still uncertain, but never more than 25 points at once. Hints don't count either way. It starts near your game rating, so it settles after a few puzzles.
// Kept in this browser and, when signed in, on the account (user metadata "prating") so every device shares it.

const SCALE = 173.7178, TAU = 0.5, MIN_RD = 50, MAX_RD = 350, START_RD = 120, MAX_STEP = 25, VERSION = 2;
const blank = () => ({ v: VERSION, r: 1500, rd: MAX_RD, vol: 0.06, n: 0, seeded: false, hist: [], t: 0 });
// v1 swung too far (a few misses could cost hundreds of points): start the rating over, keep the endgame level
const upgrade = (o) => (o && o.v === VERSION ? o : { ...blank(), eg: o && o.eg, egN: o && o.egN });
let st = blank(), storeKey = 'wsc-prating', remoteSave = null, saveTimer = null;
const listeners = new Set();
export function onRatingChange(fn) { listeners.add(fn); }
const emit = (change) => listeners.forEach((fn) => { try { fn(change); } catch (e) { console.warn(e); } });

function loadLocal() { try { const o = JSON.parse(localStorage.getItem(storeKey) || 'null'); st = o ? { ...blank(), ...upgrade(o) } : blank(); } catch (e) { st = blank(); } }
function save(change) {
  try { localStorage.setItem(storeKey, JSON.stringify(st)); } catch (e) { /* ignore */ }
  if (remoteSave) { clearTimeout(saveTimer); saveTimer = setTimeout(() => remoteSave({ ...st }).catch((e) => console.warn('Could not save puzzle rating', e)), 1500); }
  emit(change);
}
loadLocal();

// Signed in: use the account's copy (whichever has more puzzles counted wins)
export function useRatingAccount(userId, remote, saveFn) {
  storeKey = 'wsc-prating:' + userId; loadLocal();
  const used = (x) => (x.n || 0) + (x.egN || 0);
  if (remote && typeof remote === 'object' && used(upgrade(remote)) > used(st)) st = { ...blank(), ...upgrade(remote) };
  remoteSave = saveFn;
  save(null);
}
export function useRatingGuest() { remoteSave = null; storeKey = 'wsc-prating'; loadLocal(); emit(null); }

// Start near your game rating (puzzle ratings run a little above game ratings)
export function seedFromGames(gameRating) {
  if (st.seeded || st.n > 0 || !(gameRating > 0)) return;
  st.r = Math.max(600, Math.min(2600, Math.round(gameRating + 150)));
  st.rd = START_RD; st.seeded = true;
  save(null);
}

export function getRating() {
  const h = st.hist, back = h.length > 10 ? h[h.length - 11] : h[0];
  return { r: Math.round(st.r), rd: Math.round(st.rd), n: st.n, trend: back === undefined ? 0 : Math.round(st.r - back), settled: st.rd < 110 };
}
// The level to serve puzzles at: a little below your rating while it's still uncertain, so you start easier
export function targetLevel() { return Math.round(st.r - Math.max(0, st.rd - 80) / 3); }

// One result against a puzzle of rating pr (deviation prd). solved: true/false. Returns the change.
export function rate(pr, prd, solved) {
  const mu = (st.r - 1500) / SCALE, phi = st.rd / SCALE, muj = (pr - 1500) / SCALE, phij = Math.max(30, prd || 150) / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * phij * phij) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muj)));
  const s = solved ? 1 : 0;
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (s - E);
  // new volatility (Illinois method, as in Glickman's paper)
  const a = Math.log(st.vol * st.vol), f = (x) => (Math.exp(x) * (delta * delta - phi * phi - v - Math.exp(x))) / (2 * Math.pow(phi * phi + v + Math.exp(x), 2)) - (x - a) / (TAU * TAU);
  let A = a, B, k = 1;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { while (f(a - k * TAU) < 0) k++; B = a - k * TAU; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 60 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (s - E);
  const before = st.r;
  // never more than 25 points for one puzzle, like the daily-puzzle ratings people are used to
  st.r = Math.max(400, Math.min(3200, st.r + Math.max(-MAX_STEP, Math.min(MAX_STEP, muNew * SCALE + 1500 - st.r))));
  st.rd = Math.max(MIN_RD, Math.min(MAX_RD, phiNew * SCALE));
  st.vol = Math.min(0.2, vol);
  st.n++; st.t = Date.now();
  st.hist.push(Math.round(before)); if (st.hist.length > 30) st.hist.shift();
  const change = Math.round(st.r) - Math.round(before);
  save(change);
  return change;
}

/* ---------- endgame level: how hard the engine defends (or attacks) in endgame practice ---------- */
// 1 Beginner … 7 Full Stockfish. Starts easy; a converted (or held) endgame moves it up, a slip moves it down.
export const EG_LEVELS = ['', 'Beginner', 'Casual', 'Club', 'Strong club', 'Expert', 'Master', 'Full Stockfish'];
export const EG_MAX = 7;
export function egLevel() { return Math.max(1, Math.min(EG_MAX, st.eg || 2)); }
// ok: you converted / held it. Returns { from, to }.
export function egResult(ok) {
  const from = egLevel();
  st.eg = Math.max(1, Math.min(EG_MAX, from + (ok ? 1 : -1)));
  st.egN = (st.egN || 0) + 1; st.t = Date.now();
  save(null);
  return { from, to: st.eg };
}
