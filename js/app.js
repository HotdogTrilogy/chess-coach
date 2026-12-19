window.__appBooted = true;
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/dist/chessground.min.js';
import { Engine, EnginePool, parseGames, candidatePgns, pgnKey, filterByClass, analyseGame, buildReport as buildFullReport, TAGS, winPctWhite, lineToText, uciToSan } from './analyze.js?v=20261218193514';
import { fetchChessCom, fetchLichess, downloadLinks, HttpError } from './fetchgames.js?v=20261218193514';
import { loadSaved, saveGames, forget } from './store.js?v=20261218193514';
import { parseHistory, buildHabits, rowsToRecords } from './habits.js?v=20261218193514';
import { initAccounts, accountActive, analyzeAccount, coachPreview } from './account.js?v=20261218193514';
import { coachStatus, coachAsk, logPuzzle, logGuest } from './cloud.js?v=20261218193514';
import { getEvals, putEvals, gameKey, allSavedEvals } from './evalcache.js?v=20261218193514';
import { loadLocal as loadBoardPrefs, cgOptions, onPrefsChange, playSound, soundForMove, getPrefs, update as updateBoardPrefs } from './board.js?v=20261218193514';
import { openBoardSettings } from './settings.js?v=20261218193514';
import { openFeedback, openInbox } from './feedback.js?v=20261218193514';
import { shareLink, sharedFromUrl, openShared } from './sharepz.js?v=20261218193514';
import { maybeStartTour } from './tour.js?v=20261218193514';
import { haptic } from './haptics.js?v=20261218193514';
import * as REP from './rep.js?v=20261218193514';
import * as M from './motifs.js?v=20261218193514';
const VER_KEY = 'wsc-pz-verified';
let verCache = null;
import { Annotator } from './annotate.js?v=20261218193514';
import * as prog from './pzprogress.js?v=20261218193514';
import * as daily from './daily.js?v=20261218193514';
import * as PR from './prating.js?v=20261218193514';
import * as EXT from './extpuzzles.js?v=20261218193514';
import { initInstall, wireInstallButton } from './install.js?v=20261218193514';
import { loadBook, bookInfo, onBookReady } from './book.js?v=20261218193514';
import { connectLichess, finishLichessLogin, explorerConnected, explore, explorerSource, setExplorerSource, disconnectLichess } from './explorer.js?v=20261218193514';
// Back from "Connect Lichess": finish it (this also clears the sign-in code from the address bar right away)
finishLichessLogin().then((r) => {
  if (!r) return;
  const msg = { connected: 'Lichess connected. Open a puzzle or drill and tap Explorer in the analysis panel.', denied: 'Lichess connection cancelled.', failed: "Couldn't connect Lichess. Try again in a minute." }[r];
  if (r === 'connected') { try { localStorage.setItem('wsc-lines-view', 'explorer'); } catch (e) { /* ignore */ } linesView = 'explorer'; }
  const t = $('toast'); if (t && msg) { t.textContent = msg; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 6000); }
});
initInstall();
wireInstallButton();

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CDN_ENGINE = 'https://cdn.jsdelivr.net/npm/stockfish@19.0.1/bin/stockfish-19-asm.js';
const LOCAL_ENGINE = 'engine/stockfish-19-lite-single.js';
// Use the faster engine shipped with the hosted version when it's there; otherwise the CDN one.
async function engineCandidates() {
  const list = [];
  try {
    const r = await fetch('engine/stockfish-19-lite-single.wasm', { method: 'HEAD' });
    if (r.ok && typeof WebAssembly === 'object') list.push(LOCAL_ENGINE);
  } catch (e) { /* not hosted with engine */ }
  list.push(CDN_ENGINE); // plain-JavaScript engine: slower, but works where WebAssembly is blocked
  return list;
}
async function startPool(size) {
  let lastErr;
  for (const url of await engineCandidates()) {
    const pool = new EnginePool(url, size);
    try { await pool.init(); console.info('Engine started:', url); return pool; }
    catch (e) { lastErr = e; console.warn('Engine failed:', url, e); pool.terminate(); }
  }
  throw lastErr || new Error('No engine available');
}

// Board look (colors, pieces, sounds): apply saved choices right away, and live when they change
loadBoardPrefs();
onPrefsChange(() => { if (state && state.cg) { state.cg.set(cgOptions()); state.cg.redrawAll(); } });
const loaderOn = () => document.body.classList.contains('loading');
/* ---------- loading screen (shown until we know what to show) ---------- */
// Previews: add #loading-demo to the address to watch it, or #loading-stuck to see the "taking too long" state
const LOADER_DEMO = location.hash === '#loading-demo' || location.hash === '#loading-stuck';
const STALL_MS = location.hash === '#loading-stuck' ? 4000 : 20000;
let loaderSafety = setTimeout(loaderStalled, STALL_MS);
function loader(text, pct = null) {
  if (!loaderOn()) return;
  if (LOADER_DEMO) { if (location.hash === '#loading-stuck') return; text = 'Loading preview · tap anywhere to close'; pct = null; }
  $('loader').classList.remove('stuck'); $('loaderStuck').classList.add('hidden');
  $('loaderText').textContent = text;
  $('loaderBarWrap').classList.toggle('hidden', pct === null);
  if (pct !== null) $('loaderBar').style.width = Math.max(3, Math.min(100, pct)) + '%';
  clearTimeout(loaderSafety); loaderSafety = setTimeout(loaderStalled, STALL_MS); // no progress for a while: say so
}
function loaderStalled() {
  if (!loaderOn() || (LOADER_DEMO && location.hash !== '#loading-stuck')) return;
  $('loader').classList.add('stuck'); $('loaderStuck').classList.remove('hidden');
}
$('loaderRetry').addEventListener('click', () => { if (LOADER_DEMO) history.replaceState(null, '', location.pathname); location.reload(); });
$('loaderSkip').addEventListener('click', () => { if (LOADER_DEMO) history.replaceState(null, '', location.pathname); hideLoader(true); });
// Typing a preview link into an already-open page: start over so the preview shows
window.addEventListener('hashchange', () => { if (/^#loading-(demo|stuck)$/.test(location.hash)) location.reload(); });
if (location.hash === '#loading-demo') {
  setTimeout(() => { $('loaderText').textContent = 'Loading preview · tap anywhere to close'; }, 0);
  $('loader').addEventListener('click', () => { history.replaceState(null, '', location.pathname); hideLoader(true); });
}
// The old TV screensaver: the logo drifts, bounces off the edges and changes color on every bounce
const DVD_COLORS = ['#3b6e4f', '#c9a227', '#2f6fb3', '#c0392b', '#8e44ad', '#d9822b', '#16a085'];
let dvdRaf = null;
(function startDvd() {
  const box = $('loader'), logo = $('dvd');
  if (!box || !logo) return;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let x = Math.random() * 0.6 + 0.1, y = Math.random() * 0.5 + 0.1, ci = +logo.dataset.ci || 0, last = performance.now();
  let vx = (Math.random() < 0.5 ? -1 : 1) * 70, vy = (Math.random() < 0.5 ? -1 : 1) * 52; // px per second (slow drift)
  let px = null, py = null;
  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const status = box.querySelector('.loader-status');
    const W = box.clientWidth - logo.offsetWidth, H = (status ? status.offsetTop : box.clientHeight) - logo.offsetHeight - 16; // stay above the status area
    if (px === null) { px = x * Math.max(0, W); py = y * Math.max(0, H); }
    if (still) { px = W / 2; py = H / 2; } else {
      px += vx * dt; py += vy * dt;
      let bounced = false;
      if (px <= 0) { px = 0; vx = Math.abs(vx); bounced = true; } else if (px >= W) { px = Math.max(0, W); vx = -Math.abs(vx); bounced = true; }
      if (py <= 0) { py = 0; vy = Math.abs(vy); bounced = true; } else if (py >= H) { py = Math.max(0, H); vy = -Math.abs(vy); bounced = true; }
      if (bounced) { ci = (ci + 1) % DVD_COLORS.length; logo.style.color = DVD_COLORS[ci]; }
    }
    logo.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    if (!still) dvdRaf = requestAnimationFrame(step);
  };
  dvdRaf = requestAnimationFrame(step);
})();
function hideLoader(force = false) {
  if (LOADER_DEMO && !force) return; // previews stay up until closed
  clearTimeout(loaderSafety);
  cancelAnimationFrame(dvdRaf);
  if (!document.body.classList.contains('loading')) return;
  document.body.classList.remove('loading');
  const el = $('loader'); el.classList.add('gone'); setTimeout(() => el.classList.add('hidden'), 350);
  window.scrollTo({ top: 0 });
}

const state = { platform: 'chesscom', pool: null, stop: false, report: null, user: '', games: [] };

/* ---------- settings memory ---------- */
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('wsc-prefs') || '{}');
    if (p.platform) setPlatform(p.platform);
    if (p.user) $('username').value = p.user;
    if (p.count) $('count').value = p.count;
    if (p.cls) $('cls').value = p.cls;
    if (p.depth) $('depth').value = p.depth;
    if (p.hist) $('hist').value = p.hist;
  } catch (e) { /* storage unavailable */ }
}
function savePrefs() {
  try { localStorage.setItem('wsc-prefs', JSON.stringify({ platform: state.platform, user: $('username').value.trim(), count: $('count').value, cls: $('cls').value, depth: $('depth').value, hist: $('hist').value })); } catch (e) { /* ignore */ }
}
function setPlatform(v) {
  state.platform = v;
  document.querySelectorAll('#platform button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
}
document.querySelectorAll('#platform button').forEach((b) => b.addEventListener('click', () => setPlatform(b.dataset.v)));

function show(id, on = true) { $(id).classList.toggle('hidden', !on); }
function setErr(id, msg) { $(id).textContent = msg || ''; show(id, !!msg); }

/* ---------- getting games ---------- */
$('go').addEventListener('click', async () => {
  if (accountActive()) { await analyzeAccount(); return; }
  const user = $('username').value.trim();
  setErr('setupErr', '');
  if (!user) { setErr('setupErr', 'Enter your username first.'); return; }
  savePrefs();
  const max = parseInt($('count').value, 10), cls = $('cls').value, hist = parseInt($('hist').value, 10);
  $('go').disabled = true; $('go').textContent = 'Fetching your games…';
  try {
    const got = state.platform === 'lichess'
      ? await fetchLichess(user, max, cls, (s) => { $('go').textContent = s; }, hist)
      : await fetchChessCom(user, max, cls, (s) => { $('go').textContent = s; }, hist);
    const rec = await saveGames(user, state.platform, got.history + '\n\n' + got.pgn);
    await runAnalysis(rec ? rec.pgn : got.pgn, user, max, cls, false, rec ? rec.pgn : got.history);
    logGuest('open');
  } catch (e) {
    const site = state.platform === 'lichess' ? 'Lichess' : 'Chess.com';
    const saved = await loadSaved(user);
    if (e.notFound) setErr('setupErr', `Couldn't find "${user}" on ${site}. Check the spelling.`);
    else if (e instanceof HttpError) setErr('setupErr', `${site} didn't send your games right now (error ${e.status}). Wait a minute and try again${saved ? ', or analyze your saved games below' : ''}.`);
    else if (saved) { setErr('setupErr', `${site} can't be reached from this page, so your saved games are shown below.`); renderSaved(); }
    else openUpload(true);
  } finally { $('go').disabled = false; $('go').textContent = 'Analyze my games'; }
});

$('showUpload').addEventListener('click', (e) => { e.preventDefault(); openUpload(false); });

function openUpload(blocked) {
  const user = $('username').value.trim();
  const links = downloadLinks(state.platform, user, $('count').value, $('cls').value);
  $('uploadWhy').textContent = blocked
    ? "This page can't download your games by itself here, so it takes two quick steps:"
    : 'Add a PGN file of your games:';
  $('dlLinks').innerHTML = links.length
    ? links.map((l) => `<a class="btn secondary" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')
    : '<span class="muted small">Enter your username above to get download links.</span>';
  if (state.platform === 'chesscom' && links.length) $('dlLinks').insertAdjacentHTML('beforeend', '<p class="small muted" style="flex-basis:100%">Each link has one month of games. Use one or several.</p>');
  $('upUser').value = user;
  renderSaved();
  show('upload'); $('upload').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const drop = $('drop');
['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', async (e) => { e.preventDefault(); await readFiles(e.dataTransfer.files); });
$('file').addEventListener('change', async (e) => { await readFiles(e.target.files); });
async function readFiles(files) {
  const texts = [];
  for (const f of files) texts.push(await f.text());
  $('paste').value = texts.join('\n\n');
}

$('goUpload').addEventListener('click', async () => {
  setErr('uploadErr', '');
  const text = $('paste').value;
  if (!text.trim()) { setErr('uploadErr', 'Pick a .pgn file or paste your games first.'); return; }
  const who = parseGames(text, $('upUser').value.trim() || $('username').value.trim()).user;
  const rec = who ? await saveGames(who, null, text) : null;
  const all = rec ? rec.pgn : text;
  await runAnalysis(all, who, parseInt($('count').value, 10), $('cls').value, true, all);
});

/* ---------- games saved in this browser ---------- */
async function renderSaved() {
  const user = $('username').value.trim() || $('upUser').value.trim();
  const rec = await loadSaved(user);
  for (const id of ['savedBox', 'savedBoxUp']) {
    const el = $(id);
    if (!rec) { el.innerHTML = ''; show(id, false); continue; }
    const when = new Date(rec.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    el.innerHTML = `<p class="small"><b>Saved in this browser:</b> ${rec.count} games for ${esc(rec.display)} (updated ${esc(when)}).${id === 'savedBoxUp' ? ' A new file adds to these, so you only need games played since then.' : ''}</p>
      <div class="actions"><button class="btn secondary" data-saved="go">Analyze saved games</button><button class="btn ghost" data-saved="forget">Forget them</button></div>`;
    el.querySelector('[data-saved=go]').addEventListener('click', () => runAnalysis(rec.pgn, rec.display, parseInt($('count').value, 10), $('cls').value, false, rec.pgn));
    el.querySelector('[data-saved=forget]').addEventListener('click', async () => { await forget(rec.user); renderSaved(); });
    show(id);
  }
}
$('username').addEventListener('change', renderSaved);
$('username').addEventListener('blur', renderSaved);
$('upUser').addEventListener('change', renderSaved);

/* ---------- analysis run ---------- */
async function ensurePool() {
  if (state.pool) return state.pool;
  $('progText').textContent = 'Starting the engine…';
  const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  state.pool = await startPool(size);
  return state.pool;
}
function filterRecs(recs, cls) {
  return cls && cls !== 'all' ? recs.filter((r) => (cls === 'slow' ? (r.cls === 'classical' || r.cls === 'daily') : r.cls === cls)) : recs;
}
// Signed-in users: analyze straight from their saved games
async function analyzeRows(rows, names) {
  // Accounts: every device analyzes the same way (all time controls, standard depth, start with 20)
  const max = 20, cls = 'all';
  savePrefs();
  const pgnText = rows.filter((r) => r.pgn).map((r) => r.pgn).join('\n\n');
  state.accountRows = rows;
  await runAnalysis(pgnText, names, max, cls, false, null, rows);
}
// Signed-in users: refresh Habits when more history arrives
let habitsTimer = null;
function rowsChanged(rows) {
  state.accountRows = rows;
  if (!state.report) return;
  clearTimeout(habitsTimer);
  habitsTimer = setTimeout(() => {
    try { state.histRecs = rowsToRecords(rows); state.habits = buildHabits(filterRecs(state.histRecs, accountActive() ? 'all' : $('cls').value)); renderHabits(state.habits); renderOverview(state.report); } catch (e) { console.warn(e); }
    // New games (or moves for older ones) arrived: fold them into the background analysis
    if (bg.args) startBackground(rows.filter((r) => r.pgn).map((r) => r.pgn).join('\n\n'), bg.args.names, bg.args.cls, bg.args.movetime);
  }, 1500);
}

async function runAnalysis(text, user, max, cls, fromUpload = false, historyText = null, rows = null) {
  stopBackground();
  let parsed = parseGames(text, user, { limit: max, cls });
  if (!parsed.games.length && cls !== 'all') parsed = parseGames(text, user, { limit: max }); // nothing in that time control: use everything rather than fail
  let games = parsed.games.slice(0, max);
  if (!games.length) {
    const msg = parsed.total
      ? `Found ${parsed.total} games but none were played by "${[].concat(user).join(' / ')}". Check the username.`
      : 'No games found in that text. Make sure it is a PGN file.';
    if (fromUpload) setErr('uploadErr', msg); else setErr('setupErr', msg);
    hideLoader();
    return;
  }
  state.user = parsed.user;
  try {
    const recs = rows ? rowsToRecords(rows) : parseHistory(historyText || text, parsed.user);
    state.histRecs = recs;
    state.habits = buildHabits(filterRecs(recs, cls));
  } catch (e) { console.warn('Habits failed', e); state.habits = null; }
  show('setup', false); show('upload', false); show('report', false); show('progress');
  $('progress').scrollIntoView({ behavior: 'smooth', block: 'start' });
  state.stop = false;
  const movetime = accountActive() ? 200 : parseInt($('depth').value, 10);
  // Games analyzed before (at this depth or deeper) come straight from the saved results
  const cached = new Map();
  for (const g of games) { const ev = await getEvals(g, movetime); if (ev) cached.set(g, ev); }
  const todo = games.filter((g) => !cached.has(g));
  if (todo.length) {
    try { await ensurePool(); }
    catch (e) {
      hideLoader();
      $('progText').innerHTML = `<span class="err">The chess engine could not start in this browser.</span> Try a recent Chrome, Safari or Firefox. <span class="small muted">(${esc(e && e.message || e)})</span>`;
      return;
    }
  }
  const totalPos = todo.reduce((s, g) => s + g.plies.length + 1, 0);
  let done = 0; const t0 = performance.now();
  const origAnalyse = state.pool ? state.pool.analyse.bind(state.pool) : null;
  if (state.pool) state.pool.analyse = async (fen, mt) => { const r = await origAnalyse(fen, mt); done++; tick(); return r; };
  function tick() {
    const pct = Math.min(100, (done / totalPos) * 100);
    $('progBar').style.width = pct.toFixed(1) + '%';
    const el = (performance.now() - t0) / 1000;
    const eta = done > 20 ? Math.max(0, (el / done) * (totalPos - done)) : null;
    $('progText').textContent = `${done} of ${totalPos} positions checked` + (eta !== null ? ` · about ${fmtTime(eta)} left` : '');
    if (loaderOn()) loader(`Analyzing ${todo.length} new game${todo.length > 1 ? 's' : ''}` + (eta !== null ? ` · about ${fmtTime(eta)} left` : ''), pct);
  }
  // Analysis kept from earlier in this visit (same player, time control and depth) is reused
  const ctx = [[].concat(user).join('/'), cls, movetime].join('|');
  if (bg.ctx !== ctx) { bg.ctx = ctx; bg.analysed = new Map(); }
  const already = games.length - todo.length;
  $('progTitle').textContent = todo.length
    ? `Analyzing ${todo.length} new game${todo.length > 1 ? 's' : ''}${already ? ` (${already} already done)` : ''}…`
    : 'Loading your analysis…';
  $('progBar').style.width = '0%';
  const analysed = [];
  for (let gi = 0; gi < games.length; gi++) {
    if (state.stop) break;
    const pre = cached.get(games[gi]) || null;
    const g = await analyseGame(games[gi], state.pool, movetime, () => state.stop, pre);
    if (g) { analysed.push(g); bg.analysed.set(gameKey(g), g); if (!pre) putEvals(g, movetime, g.rawEvals); }
  }
  if (origAnalyse) state.pool.analyse = origAnalyse;
  show('progress', false);
  if (!analysed.length) { hideLoader(); show('setup'); setErr('setupErr', 'Stopped before any game finished. Try again with fewer games or Quick depth.'); return; }
  state.games = [...bg.analysed.values()];
  state.report = buildReport(state.games);
  if (rows && state.accountRows) { // more history may have arrived while the engine was working
    try { state.histRecs = rowsToRecords(state.accountRows); state.habits = buildHabits(filterRecs(state.histRecs, cls)); } catch (e) { /* keep earlier habits */ }
  }
  renderReport();
  if (!state.stop) startBackground(text, [].concat(user), cls, movetime);
}

/* ---------- analyze every remaining game in the background ---------- */
const bg = { ctx: '', analysed: new Map(), token: 0, paused: false, left: 0, total: 0, queue: [], queued: new Set(), dates: new Map(), running: false, args: null, priorityFrom: '' };
// Newest first; games inside the "By date" period (if one is picked) jump the line
function sortQueue() {
  const pf = bg.priorityFrom;
  bg.queue.sort((a, b) => {
    const da = pgnDate(a), db = pgnDate(b);
    if (pf) { const ia = da >= pf, ib = db >= pf; if (ia !== ib) return ia ? -1 : 1; }
    return db > da ? 1 : db < da ? -1 : 0;
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function stopBackground() { bg.token++; bg.args = null; bg.queue = []; bg.queued = new Set(); bg.running = false; bgPill(''); }
function bgPill(html) { const el = $('bgPill'); el.classList.remove('bgpill'); el.innerHTML = html; el.classList.toggle('hidden', !html); }
const ICON_PAUSE = '<svg viewBox="0 0 10 10"><rect x="1.5" y="1" width="2.5" height="8" rx=".6"/><rect x="6" y="1" width="2.5" height="8" rx=".6"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 10 10"><path d="M2.5 1.2v7.6a.5.5 0 0 0 .76.43l6.1-3.8a.5.5 0 0 0 0-.86l-6.1-3.8a.5.5 0 0 0-.76.43z"/></svg>';
function bgStatus() {
  const done = bg.total - bg.left, pct = bg.total ? Math.round((done / bg.total) * 100) : 0;
  const el = $('bgPill');
  el.classList.add('bgpill');
  el.innerHTML = `<span class="ring" style="--p:${pct}"></span><span>${bg.paused ? 'Paused' : 'Analyzing'} ${done.toLocaleString()} / ${bg.total.toLocaleString()}</span><button type="button" class="iconbtn" id="bgToggle" aria-label="${bg.paused ? 'Resume' : 'Pause'} analysis" title="${bg.paused ? 'Resume' : 'Pause'}">${bg.paused ? ICON_PLAY : ICON_PAUSE}</button>`;
  el.classList.remove('hidden');
  $('bgToggle').onclick = () => { bg.paused = !bg.paused; bgStatus(); };
}
const pgnDate = (pgn) => { const t = (k) => (pgn.match(new RegExp('\\[' + k + ' "([^"]*)"\\]')) || [])[1] || ''; return (t('UTCDate') || t('Date')) + ' ' + t('UTCTime'); };
// Adds games to the background queue (starting the worker if needed). Newest games go first.
function startBackground(text, names, cls, movetime) {
  const same = bg.args && bg.args.cls === cls && bg.args.movetime === movetime && bg.args.names.join('/') === names.join('/');
  if (!same) { bg.token++; bg.queue = []; bg.queued = new Set(); bg.dates = new Map(); bg.running = false; bg.total = 0; bg.left = 0; }
  bg.args = { names, cls, movetime };
  const known = new Set([...bg.analysed.values()].map((g) => g.link).filter(Boolean));
  const add = candidatePgns(text, names, cls).filter((pgn) => { const k = pgnKey(pgn); return !k || (!known.has(k) && !bg.queued.has(k)); });
  if (!add.length && !bg.running) return;
  add.forEach((pgn) => { const k = pgnKey(pgn); if (k) bg.queued.add(k); });
  for (const pgn of candidatePgns(text, names, cls)) bg.dates.set(pgnKey(pgn) || pgn.slice(0, 200), pgnDate(pgn));
  bg.queue.push(...add);
  sortQueue();
  bg.left = bg.queue.length; bg.total = bg.analysed.size + bg.left;
  if (!bg.running) runBackground(bg.token);
  else bgStatus();
}
async function runBackground(token) {
  const alive = () => token === bg.token;
  bg.running = true;
  // 1. Games already analyzed (on this device, or synced from your account) load in one quick pass, no engine
  try {
    const saved = await allSavedEvals();
    if (saved.size && alive()) {
      const rest = [], { movetime, names } = bg.args;
      let loaded = 0, slice = performance.now();
      bgPill('<span class="ring" style="--p:0"></span><span>Loading your saved analysis…</span>');
      for (const pgn of bg.queue) {
        if (!alive()) return;
        const g = parseGames(pgn, names).games[0];
        const pre = g && saved.get(gameKey(g));
        if (g && bg.analysed.has(gameKey(g))) continue;
        if (pre && pre.length === g.plies.length + 1) {
          const done = await analyseGame(g, null, movetime, () => !alive(), pre);
          if (done) { bg.analysed.set(gameKey(done), done); loaded++; }
        } else rest.push(pgn);
        if (performance.now() - slice > 12) { await sleep(0); slice = performance.now(); } // keep the page responsive
      }
      if (!alive()) return;
      bg.queue = rest;
      if (loaded) refreshReport();
    }
  } catch (e) { console.warn('Loading saved analysis failed; continuing game by game', e); }
  bg.left = bg.queue.length; bg.total = bg.analysed.size + bg.left;
  // 2. Only games never analyzed before use the engine
  if (!bg.queue.length) { bgPill(''); bg.running = false; return; }
  bgStatus();
  let sinceRefresh = 0, lastRefresh = Date.now();
  try {
    while (alive() && bg.queue.length) {
      const pgn = bg.queue.shift();
      const { movetime, names } = bg.args;
      const { games } = parseGames(pgn, names);
      const g = games[0];
      if (g && !bg.analysed.has(gameKey(g))) {
        while (alive() && (bg.paused || document.hidden)) await sleep(1000);
        if (!alive()) return;
        const pre = await getEvals(g, movetime);
        if (!pre) { try { await ensurePool(); } catch (e) { bgPill(''); return; } }
        const done = await analyseGame(g, state.pool, movetime, () => !alive(), pre);
        if (!alive()) return;
        if (done) { bg.analysed.set(gameKey(done), done); if (!pre) putEvals(done, movetime, done.rawEvals); sinceRefresh++; }
        await sleep(pre ? 0 : 30); // stay responsive
      }
      bg.left = bg.queue.length; bg.total = bg.analysed.size + bg.left;
      bgStatus();
      if (sinceRefresh >= (bg.analysed.size > 300 ? 25 : 10) || (sinceRefresh && Date.now() - lastRefresh > (bg.analysed.size > 300 ? 45000 : 20000))) { refreshReport(); sinceRefresh = 0; lastRefresh = Date.now(); }
    }
    if (!alive()) return;
    refreshReport();
    bgPill(`✓ All ${bg.analysed.size.toLocaleString()} games analyzed`);
    setTimeout(() => { if (alive() && !bg.queue.length) bgPill(''); }, 6000);
  } finally { if (alive()) bg.running = false; }
}
// Re-render with every game analyzed so far, without moving the user off the tab they're on
function refreshReport() {
  if (!state.report) return;
  state.games = [...bg.analysed.values()];
  state.report = buildReport(state.games);
  const r = state.report;
  renderOverview(r); renderWeak(r); renderOpenings(r); renderEndgames(r); updatePuzzles(r);
  if (range.from && !$('t-range').classList.contains('hidden')) renderRangeResults();
}
function fmtTime(s) { s = Math.round(s); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; }
$('stop').addEventListener('click', () => { state.stop = true; $('stop').disabled = true; $('progText').textContent = 'Finishing the current game…'; setTimeout(() => { $('stop').disabled = false; }, 3000); });
$('again').addEventListener('click', () => { show('report', false); show('setup'); renderSaved(); window.scrollTo({ top: 0, behavior: 'smooth' }); });

/* ---------- quick mute on the puzzle board ---------- */
const ICON_SOUND_ON = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" fill="currentColor"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4"/></svg>';
const ICON_SOUND_OFF = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" fill="currentColor"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>';
const ICON_SHARE = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 2.5v10M6.5 6 10 2.5 13.5 6M5 9.5H4v8h12v-8h-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
async function sharePuzzle() {
  const p = pz.list[pz.idx]; if (!p) return;
  const label = p.drill ? `Opening: ${p.family}` : p.mateIn ? `Mate in ${p.mateIn}` : '';
  const url = shareLink(p, label);
  const text = p.mateIn ? `Can you find the mate in ${p.mateIn}?` : 'Can you find the best move?';
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Chess Coach puzzle', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { /* no clipboard */ }
  const t = $('toast');
  if (ok) { t.textContent = 'Puzzle link copied. Send it to a friend!'; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 3500); }
  else window.prompt('Copy this link to share the puzzle:', url);
}
function renderMute() {
  const p = getPrefs(), off = p.muted || p.sound === 'off';
  const b = $('pzMute');
  b.innerHTML = off ? ICON_SOUND_OFF : ICON_SOUND_ON;
  b.classList.toggle('on', off);
  b.setAttribute('aria-pressed', String(off));
  b.title = b.ariaLabel = off ? 'Turn sounds on' : 'Mute sounds';
  b.setAttribute('aria-label', b.title);
}
$('pzShare').innerHTML = ICON_SHARE;
$('pzShare').addEventListener('click', sharePuzzle);
{ const shared = sharedFromUrl(); if (shared) openShared(shared); }
window.addEventListener('hashchange', () => { const sh = sharedFromUrl(); if (sh) openShared(sh); });
$('pzMute').addEventListener('click', () => {
  const p = getPrefs();
  if (p.sound === 'off') updateBoardPrefs({ sound: 'tap', muted: false }); // sounds were switched off in settings: turn the default back on
  else updateBoardPrefs({ muted: !p.muted });
  renderMute();
  if (!getPrefs().muted) playSound('move');
});
onPrefsChange(renderMute);
renderMute();

/* ---------- logo: back to the home page ---------- */
$('homeLink').addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return; // let "open in new tab" work
  e.preventDefault();
  if (!$('report').classList.contains('hidden')) openTab('overview', { scroll: false });
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* ---------- tabs ---------- */
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.t === 'more') {
    if (bottomBar()) { openMoreSheet(); return; }
    const open = $('tabs').classList.toggle('more-open'); b.setAttribute('aria-expanded', String(open)); b.querySelector('span').textContent = open ? 'Less' : 'More'; return;
  }
  if (b.dataset.t === 'analysis') { openAnalysis(); return; }
  openTab(b.dataset.t);
}));
// Phones and tablets: the tabs become a bottom bar; Habits, Weak spots and the extras live in a More sheet
const bottomBar = () => window.matchMedia('(max-width: 959px)').matches;
const MORE_ITEMS = [['habits', 'Patterns in how you play'], ['weak', 'The mistakes you repeat most'], ['analysis', 'A free board with the engine'], ['range', 'Your results over time'], ['coach', 'Ask about your games']];
let moreSheet = null;
function closeMoreSheet() { if (moreSheet) { moreSheet.remove(); moreSheet = null; document.querySelector('#tabs .tab-more').setAttribute('aria-expanded', 'false'); } }
function openMoreSheet() {
  if (moreSheet) { closeMoreSheet(); return; }
  const cur = (document.querySelector('#tabs button.on') || {}).dataset || {};
  const items = MORE_ITEMS.filter(([t]) => { const b = document.querySelector(`#tabs [data-t="${t}"]`); return b && !b.classList.contains('hidden'); });
  moreSheet = document.createElement('div');
  moreSheet.className = 'more-sheet';
  moreSheet.innerHTML = `<div class="ms-panel" role="dialog" aria-modal="true" aria-label="More"><div class="ms-grab"></div>${items.map(([t, sub]) => {
    const b = document.querySelector(`#tabs [data-t="${t}"]`);
    return `<button type="button" data-t="${t}" class="${cur.t === t ? 'on' : ''}">${b.querySelector('svg').outerHTML}<span>${b.querySelector('span').textContent}<small>${sub}</small></span></button>`;
  }).join('')}</div>`;
  document.body.appendChild(moreSheet);
  document.querySelector('#tabs .tab-more').setAttribute('aria-expanded', 'true');
  moreSheet.addEventListener('click', (e) => {
    const it = e.target.closest('button[data-t]');
    if (it) { closeMoreSheet(); document.querySelector(`#tabs [data-t="${it.dataset.t}"]`).click(); return; }
    if (!e.target.closest('.ms-panel')) closeMoreSheet();
  });
  const first = moreSheet.querySelector('button'); if (first) first.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && moreSheet) closeMoreSheet(); });
window.addEventListener('resize', () => { if (moreSheet && !bottomBar()) closeMoreSheet(); });
function openTab(t, { scroll = true, train = null } = {}) {
  // leaving the training board (drills / endgames) for the normal puzzles: back to Up next
  if (t === 'puzzles' && !train && pz.train) { pz.train = null; pz.queue = 'next'; if (pz.report) setPzFilter(); }
  document.body.classList.toggle('pz-train', !!train);
  document.body.classList.toggle('pz-analysis', train === 'analysis');
  document.body.classList.toggle('pz-eg', train === 'endgames');
  if (train !== 'analysis') anLiveStop();
  if (t === 'puzzles' && train === 'endgames') setTimeout(egClockStart, 0);
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === (train || t)));
  if (t === 'endgames' && state.report) renderEndgames(state.report);
  ['overview', 'habits', 'weak', 'openings', 'endgames', 'puzzles', 'range', 'coach'].forEach((x) => show('t-' + x, x === t));
  if (t === 'range') renderRange();
  if (t === 'openings' && state.report) renderOpenings(state.report);
  if (t === 'overview' && $('progressCard')) renderProgress($('progressCard'));
  document.body.classList.toggle('pz-wide', t === 'puzzles');
  { const m = document.querySelector('#tabs .tab-more'); if (m) m.classList.toggle('sub-on', ['habits', 'weak', 'range', 'coach'].includes(t)); }
  document.body.classList.add('report-wide');
  if (t === 'puzzles' && state.cg) setTimeout(() => state.cg.redrawAll(), 30);
  if (t === 'puzzles') fitPzPhone();
  if (scroll) {
    if (getComputedStyle($('tabs')).position === 'fixed') {
      // sidebar layout: puzzles line up with the top of the screen, other tabs start at the top of the page
      if (t === 'puzzles') { const y = $('t-puzzles').getBoundingClientRect().top + window.scrollY - 14; window.scrollTo({ top: y, behavior: 'smooth' }); }
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    } else $('tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => {
    if (!$('t-overview').classList.contains('hidden') && $('progressCard')) renderProgress($('progressCard')); if (state.cg && !$('t-puzzles').classList.contains('hidden')) { state.cg.redrawAll(); const d = pz.line && pz.line[pz.base + 1] && pz.line[pz.base + 1].lm; if (d && document.querySelector('.sq-badge.good')) markSquare(d[1], 'good'); } }, 120); });

/* ---------- report rendering ---------- */
function themeLink(theme, label) {
  return `<a class="btn secondary" href="https://lichess.org/training/${encodeURIComponent(theme)}" target="_blank" rel="noopener">${esc(label || 'Lichess puzzles')} ↗</a>`;
}
function weaknessTheme(w) {
  if (w.tag === 'endgameError') {
    const counts = {};
    w.examples.forEach((e) => { if (e.m.endTheme) counts[e.m.endTheme] = (counts[e.m.endTheme] || 0) + 1; });
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'endgame';
  }
  if (w.tag === 'missedMate') {
    const n = Math.min(...w.examples.map((e) => e.m.mateIn || 9));
    return n <= 3 ? 'mateIn' + n : 'mate';
  }
  return w.info.theme;
}
const THEME_NAMES = { pawnEndgame: 'pawn endgames', rookEndgame: 'rook endgames', queenEndgame: 'queen endgames', knightEndgame: 'knight endgames', bishopEndgame: 'bishop endgames', queenRookEndgame: 'queen & rook endgames', endgame: 'endgames', mateIn1: 'mate in 1', mateIn2: 'mate in 2', mateIn3: 'mate in 3', mate: 'checkmates', hangingPiece: 'hanging pieces', fork: 'forks', backRankMate: 'back-rank mates', defensiveMove: 'defensive moves', promotion: 'promotion', middlegame: 'middlegame tactics', quietMove: 'quiet moves', opening: 'opening tactics' };

function renderReport() {
  const r = state.report;
  show('report');
  renderOverview(r); renderHabits(state.habits); renderWeak(r); renderOpenings(r); renderEndgames(r); renderPuzzles(r); renderCoach(r);
  setTimeout(() => { if (!$('report').classList.contains('hidden') && !document.body.classList.contains('loading')) maybeStartTour((t) => openTab(t)); }, 1500);
  const wasLoading = loaderOn();
  openTab('overview');
  if (wasLoading) hideLoader();
}

/* ---------- Daily 5 ---------- */
const FLAME = '<svg class="flame" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5c.4 2.3 2.9 3.6 2.9 6.6a2.9 2.9 0 0 1-1 2.3c.1-1.3-.6-2.3-1.5-3-.2 1.4-1.1 2.2-2 2.9A3 3 0 0 0 5.2 13 4.6 4.6 0 0 1 3.4 9.4C3.4 6 7 5 8 1.5z" fill="currentColor"/></svg>';
// Daily 5: the first five puzzles you finish from Up next each day
function renderDailyCard() {
  const el = $('dailyCard'); if (!el || !state.report) return;
  const d = daily.getDaily();
  if (!(state.report.puzzles || []).length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const label = d.finishedToday ? 'Keep going' : d.n ? `Continue (${d.n}/${d.goal})` : 'Start';
  el.innerHTML = `<div class="daily-row">
      <div class="daily-main">
        <div class="daily-head"><h2>Daily 5</h2>${d.streak ? `<span class="streak">${FLAME}${d.streak}-day streak</span>` : ''}</div>
        <div class="daily-dots" aria-label="${d.n} of ${d.goal} done">${Array.from({ length: d.goal }, (_, i) => `<i class="${i < d.n ? 'on' : ''}"></i>`).join('')}</div>
        <p class="small muted">${d.finishedToday ? 'Done for today. Keep going in Up next if you like.' : 'Your first five puzzles each day from Up next count. New mistakes from your games come first.'}</p>
      </div>
      <button type="button" class="btn ${d.finishedToday ? 'secondary' : ''}" id="dailyGo">${label}</button>
    </div>`;
  $('dailyGo').addEventListener('click', () => { pz.queue = 'next'; openTab('puzzles'); setPzFilter(); });
}
daily.onDailyChange(() => { renderDailyCard(); renderPzDaily(); });

/* ---------- progress over time (Overview) ---------- */
const CLS_NAMES = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', daily: 'Daily' };
const progress = { metric: 'rating', cls: null };
function gameDate(g) { const s = (g.headers && (g.headers.UTCDate || g.headers.Date)) || ''; const m = s.match(/(\d{4})[.\-](\d{2})[.\-](\d{2})/); return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`) : null; }
// Group into months (or weeks when the history is short)
function progressSeries() {
  const recs = (state.histRecs || []).filter((x) => x.start && !isNaN(x.start));
  const games = [...bg.analysed.values()].map((g) => ({ g, d: gameDate(g), cls: g.tc && g.tc.cls })).filter((x) => x.d);
  const classes = {};
  recs.forEach((x) => { classes[x.cls] = (classes[x.cls] || 0) + 1; });
  if (!recs.length) games.forEach((x) => { classes[x.cls] = (classes[x.cls] || 0) + 1; });
  const clsList = Object.keys(classes).filter((c) => CLS_NAMES[c]).sort((a, b) => classes[b] - classes[a]);
  if (!progress.cls || !clsList.includes(progress.cls)) progress.cls = clsList[0] || null;
  const cls = progress.cls;
  const dates = recs.filter((x) => x.cls === cls).map((x) => x.start).concat(games.filter((x) => x.cls === cls).map((x) => x.d));
  if (!dates.length) return { clsList, points: [] };
  const span = (Math.max(...dates) - Math.min(...dates)) / 864e5;
  const weekly = span < 80;
  const keyOf = (d) => {
    if (!weekly) return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); m.setUTCDate(m.getUTCDate() - ((m.getUTCDay() + 6) % 7));
    return m.toISOString().slice(0, 10);
  };
  const labelOf = (k) => weekly ? new Date(k + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : new Date(k + '-15T12:00:00Z').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  const buckets = new Map();
  const b = (k) => { if (!buckets.has(k)) buckets.set(k, { k, n: 0, last: null, lastT: 0, acc: [], bl: [] }); return buckets.get(k); };
  for (const x of recs) if (x.cls === cls) { const o = b(keyOf(x.start)); o.n++; if (!isNaN(x.myElo) && x.start.getTime() >= o.lastT) { o.last = x.myElo; o.lastT = x.start.getTime(); } }
  for (const x of games) if (x.cls === cls) { const o = b(keyOf(x.d)); if (!recs.length) o.n++; if (x.g.accuracy !== null && x.g.accuracy !== undefined) { o.acc.push(x.g.accuracy); o.bl.push(x.g.counts ? x.g.counts.blunder : 0); } }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const points = [...buckets.values()].sort((a, b) => (a.k < b.k ? -1 : 1)).map((o) => ({
    k: o.k, t: Date.parse(weekly ? o.k + 'T12:00:00Z' : o.k + '-15T12:00:00Z'), label: labelOf(o.k), games: o.n, analyzed: o.acc.length,
    rating: o.last, accuracy: o.acc.length >= 2 ? avg(o.acc) : null, blunders: o.acc.length >= 2 ? avg(o.bl) : null,
  }));
  return { clsList, points, weekly };
}
function renderProgress(card) {
  if (!card) return;
  const { clsList, points, weekly } = progressSeries();
  const M = { rating: { label: 'Rating', fmt: (v) => Math.round(v).toString(), better: 1 }, accuracy: { label: 'Accuracy', fmt: (v) => Math.round(v) + '%', better: 1 }, blunders: { label: 'Blunders / game', fmt: (v) => v.toFixed(1), better: -1 } };
  const pts = points.filter((p) => p[progress.metric] !== null && p[progress.metric] !== undefined && !isNaN(p[progress.metric]));
  const head = `<div class="prog-head"><div><h2>Your progress</h2><p class="small muted" id="progSummary"></p></div>
    <div class="prog-controls">
      <div class="seg small" role="group" aria-label="What to show">${Object.entries(M).map(([k, m]) => `<button type="button" data-m="${k}" class="${progress.metric === k ? 'on' : ''}">${m.label}</button>`).join('')}</div>
      ${clsList.length > 1 ? `<div class="seg small" role="group" aria-label="Time control">${clsList.map((c) => `<button type="button" data-c="${c}" class="${progress.cls === c ? 'on' : ''}">${CLS_NAMES[c]}</button>`).join('')}</div>` : ''}
    </div></div>`;
  let body;
  if (pts.length < 2) {
    body = `<p class="muted small prog-empty">${progress.metric === 'rating' ? 'Not enough rated games over time yet to draw a trend.' : 'A trend appears once games across at least two ' + (weekly ? 'weeks' : 'months') + ' are analyzed.'}</p>`;
  } else {
    const W = Math.max(300, Math.round(card.clientWidth - 36) || 640), H = W < 480 ? 180 : 210, L = 44, R = 18, T = 16, B = 28;
    const vals = pts.map((p) => p[progress.metric]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.15, progress.metric === 'rating' ? 20 : progress.metric === 'accuracy' ? 2 : 0.2);
    lo -= pad; hi += pad;
    if (progress.metric !== 'rating') lo = Math.max(0, lo);
    if (progress.metric === 'accuracy') hi = Math.min(100, hi);
    const step = niceStep((hi - lo) / 4); const t0 = Math.ceil(lo / step) * step;
    const ticks = []; for (let v = t0; v <= hi + 1e-9; v += step) ticks.push(v);
    const t0x = pts[0].t, t1x = pts[pts.length - 1].t;
    const x = (i) => L + (t1x === t0x ? (W - L - R) / 2 : (pts[i].t - t0x) / (t1x - t0x) * (W - L - R));
    const y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[progress.metric]).toFixed(1)}`).join(' ');
    const lastI = pts.length - 1, lastV = vals[lastI];
    body = `<div class="prog-chart" id="progChart">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${M[progress.metric].label} over time: from ${M[progress.metric].fmt(vals[0])} in ${esc(pts[0].label)} to ${M[progress.metric].fmt(lastV)} in ${esc(pts[lastI].label)}">
        ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="prog-grid"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" class="prog-ytick">${M[progress.metric].fmt(v)}</text>`).join('')}
        ${xLabels(pts, x, lastI).map((i) => `<text x="${x(i).toFixed(1)}" y="${H - 8}" class="prog-xtick">${esc(pts[i].label)}</text>`).join('')}
        <path d="${line}" class="prog-line"/>
        ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[progress.metric]).toFixed(1)}" r="${i === lastI ? 4.5 : 2.5}" class="prog-dot ${i === lastI ? 'last' : ''}"/>`).join('')}
        <text x="${Math.min(x(lastI), W - R - 2).toFixed(1)}" y="${(y(lastV) - 10).toFixed(1)}" class="prog-lastlabel">${M[progress.metric].fmt(lastV)}</text>
        <line class="prog-cross hidden" id="progCross" y1="${T}" y2="${H - B}"/>
        <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="progHit"/>
      </svg>
      <div class="prog-tip hidden" id="progTip"></div>
    </div>`;
    card.dataset.pts = '';
    setTimeout(() => bindProgressHover(pts, x, W, M[progress.metric]), 0);
  }
  card.innerHTML = head + body;
  // headline change
  if (pts.length >= 2) {
    const a = pts[0][progress.metric], z = pts[pts.length - 1][progress.metric], d = z - a, m = M[progress.metric];
    const good = d * m.better > 0, flat = Math.abs(d) < (progress.metric === 'rating' ? 5 : progress.metric === 'accuracy' ? 1 : 0.1);
    const dTxt = progress.metric === 'rating' ? (d > 0 ? '+' : '') + Math.round(d) : progress.metric === 'accuracy' ? (d > 0 ? '+' : '') + Math.round(d) + ' pts' : (d > 0 ? '+' : '') + d.toFixed(1);
    $('progSummary').innerHTML = `${esc(CLS_NAMES[progress.cls] || '')} · ${m.fmt(a)} in ${esc(pts[0].label)} → ${m.fmt(z)} in ${esc(pts[pts.length - 1].label)} <span class="prog-delta ${flat ? '' : good ? 'up' : 'down'}">${flat ? 'about the same' : dTxt}</span>`;
  } else $('progSummary').textContent = CLS_NAMES[progress.cls] || '';
  card.querySelectorAll('[data-m]').forEach((btn) => btn.addEventListener('click', () => { progress.metric = btn.dataset.m; renderProgress(card); }));
  card.querySelectorAll('[data-c]').forEach((btn) => btn.addEventListener('click', () => { progress.cls = btn.dataset.c; renderProgress(card); }));
}
// Which x labels fit without overlapping (always keep the first and last)
function xLabels(pts, x, lastI) {
  const out = [0]; const gap = 58;
  for (let i = 1; i < lastI; i++) if (x(i) - x(out[out.length - 1]) >= gap && x(lastI) - x(i) >= gap) out.push(i);
  if (lastI > 0) out.push(lastI);
  return out;
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function bindProgressHover(pts, x, W, m) {
  const hit = $('progHit'), tip = $('progTip'), cross = $('progCross'), box = $('progChart');
  if (!hit) return;
  const svg = hit.ownerSVGElement;
  const show = (clientX) => {
    const r = svg.getBoundingClientRect(); const sx = (clientX - r.left) / r.width * W;
    let i = 0, best = Infinity; pts.forEach((_, k) => { const d = Math.abs(x(k) - sx); if (d < best) { best = d; i = k; } });
    const p = pts[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.classList.remove('hidden');
    tip.innerHTML = `<b>${esc(p.label)}</b><br>${m.label}: ${m.fmt(p[progress.metric])}<br><span class="muted">${p.games} game${p.games === 1 ? '' : 's'}${progress.metric !== 'rating' ? ` · ${p.analyzed} analyzed` : ''}</span>`;
    tip.classList.remove('hidden');
    const px = x(i) / W * r.width; tip.style.left = Math.max(4, Math.min(px - tip.offsetWidth / 2, r.width - tip.offsetWidth - 4)) + 'px';
  };
  const hide = () => { tip.classList.add('hidden'); cross.classList.add('hidden'); };
  hit.addEventListener('pointermove', (e) => show(e.clientX));
  hit.addEventListener('pointerdown', (e) => show(e.clientX));
  box.addEventListener('pointerleave', hide);
}
function renderOverview(r) {
  const g = r.games;
  const pct = (x) => Math.round(x);
  const per = (n) => (n / g).toFixed(1);
  const phases = ['opening', 'middlegame', 'endgame'];
  const accs = phases.map((p) => r.phase[p].avgAcc).filter((x) => x !== null);
  const worstPhase = phases.filter((p) => r.phase[p].n >= 5).sort((a, b) => r.phase[a].avgAcc - r.phase[b].avgAcc)[0];
  const top = r.weaknesses.filter((w) => w.tag !== 'openingSlip' || w.count >= 2).slice(0, 3);
  const hb = state.habits;
  let html = '';
  if (hb && hb.now.length) html += nowCard(hb.now);
  html += `<div class="card daily-card hidden" id="dailyCard"></div>`;
  html += `<div class="card">
    <h2>Your snapshot</h2>
    <p class="muted small">${g.toLocaleString()} game${g > 1 ? 's' : ''} analyzed as <b>${esc(state.user)}</b>${bg.left > 0 && bg.ctx ? ` · the other ${bg.left.toLocaleString()} are being analyzed in the background, and this page updates as they finish` : ''}</p>
    <div class="tiles">
      <div class="tile"><div class="v">${r.record.win}–${r.record.draw}–${r.record.loss}</div><div class="k">Won–drawn–lost</div></div>
      <div class="tile"><div class="v">${pct(r.accuracy)}%</div><div class="k">Avg. accuracy</div></div>
      <div class="tile"><div class="v">${per(r.counts.blunder)}</div><div class="k">Blunders / game</div></div>
      <div class="tile"><div class="v">${per(r.counts.mistake)}</div><div class="k">Mistakes / game</div></div>
    </div>
  </div>
  <div class="card progress-card" id="progressCard"></div>
  <div class="card ${hb && hb.insights.length ? 'half' : ''}"><h2>Accuracy by game phase</h2>
    ${phases.map((p) => { const a = r.phase[p].avgAcc; if (a === null) return ''; const weak = p === worstPhase && accs.length > 1; return `<div class="bar"><span>${p[0].toUpperCase() + p.slice(1)}</span><div class="track"><div class="fill ${weak ? 'weak' : ''}" style="width:${a.toFixed(0)}%"></div></div><b>${pct(a)}%</b></div>`; }).join('')}
    ${worstPhase && accs.length > 1 ? `<p class="small muted" style="margin-top:8px">Your ${worstPhase} is your weakest phase.${worstPhase === 'endgame' ? ' Converting won endgames is the cheapest rating you can gain.' : worstPhase === 'opening' ? ' Fixing a few early lines will pay off quickly.' : ''}</p>` : ''}
  </div>`;
  if (hb && hb.insights.length) {
    html += `<div class="card half"><h2>Your habits</h2><p class="small muted">Patterns in when and how you play, from ${hb.total} games.</p>
      ${hb.insights.slice(0, 2).map((i) => `<p class="ins-line">${toneIc(i.text.tone)}<span><b>${esc(i.text.title)}.</b> ${esc(i.text.tip || '')}</span></p>`).join('')}
      <div class="actions"><button class="btn secondary" data-tab="habits">See all habits</button></div></div>`;
  }
  if (r.lowTime.of >= 4 && r.lowTime.share >= 0.3) {
    html += `<div class="card weak-card"><h3>⏱ The clock is costing you</h3><p>${pct(r.lowTime.share * 100)}% of your mistakes came when you were low on time. Spend less time on early moves, and use increment games to build a time buffer.</p></div>`;
  }
  html += `<div class="card"><h2>Focus on these first</h2><div class="focus-grid">`;
  if (!top.length) html += `<p>No big recurring mistakes found in these games. Nice! Try more games or Deep analysis for a finer read.</p>`;
  top.forEach((w, i) => {
    const theme = weaknessTheme(w);
    html += `<div class="card weak-card ${i === 0 ? 'top' : ''}">
      <h3>${i + 1}. ${esc(w.info.label)}</h3>
      <p class="small muted">${w.count} time${w.count > 1 ? 's' : ''} in ${w.games} game${w.games > 1 ? 's' : ''} · cost about ${pct(w.avgLoss)}% win chance each time</p>
      <p>${esc(w.info.tip)}</p>
      <div class="actions">
        <button class="btn" data-pz="${esc(w.tag)}">Practice your ${w.count} position${w.count > 1 ? 's' : ''}</button>
        ${themeLink(theme, 'Lichess: ' + (THEME_NAMES[theme] || theme))}
      </div></div>`;
  });
  html += `</div></div>`;
  $('t-overview').innerHTML = html;
  renderProgress($('progressCard'));
  renderDailyCard();
  bindPzButtons($('t-overview'));
  $('t-overview').querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
}

function bindPzButtons(root) {
  root.querySelectorAll('[data-pz]').forEach((b) => b.addEventListener('click', () => { setPzFilter(b.dataset.pz); openTab('puzzles'); }));
}

function nowCard(notes) {
  const bad = notes.some((n) => n.tone === 'bad');
  return `<div class="card now ${bad ? '' : 'good'}"><h3>${bad ? '⚠️ Before you play' : '✅ Good time to play'}</h3>${notes.map((n) => `<p>${esc(n.text)}</p>`).join('')}</div>`;
}
function fmtDate(d) { return d ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '?'; }
// Tilt check: quality of play (from the engine analysis) after losses and late in a sitting
function tiltCard(t) {
  const MIN = 8;
  if (!t || t.total < 20 || t.fresh.n < MIN) return '';
  const pc = (x) => Math.round(x) + '%';
  const drop = (a) => a.n >= MIN ? { acc: t.fresh.acc - a.acc, bl: t.fresh.blunders ? a.blunders / t.fresh.blunders : (a.blunders > 0 ? 2 : 1) } : null;
  const d1 = drop(t.after1), d2 = drop(t.after2), dl = t.early.n >= MIN && t.late.n >= MIN ? { acc: t.early.acc - t.late.acc, bl: t.early.blunders ? t.late.blunders / t.early.blunders : 1 } : null;
  const bad = (d) => d && (d.acc >= 3 || d.bl >= 1.3);
  let tone, title, body, tip;
  if (bad(d2) && (!bad(d1) || d2.acc > d1.acc)) {
    tone = 'bad'; title = 'Losing streaks snowball';
    body = `After two losses in a row, your accuracy drops from ${pc(t.fresh.acc)} to ${pc(t.after2.acc)} and you blunder ${t.after2.blunders.toFixed(1)} times a game (vs ${t.fresh.blunders.toFixed(1)}).`;
    tip = 'Make it a rule: two losses in a row means you stop for now.';
  } else if (bad(d1)) {
    tone = 'bad'; title = 'You tilt after a loss';
    body = `Right after a loss, your accuracy drops from ${pc(t.fresh.acc)} to ${pc(t.after1.acc)} and you blunder ${t.after1.blunders.toFixed(1)} times a game (vs ${t.fresh.blunders.toFixed(1)}).`;
    tip = 'After a loss, take a 10-minute break before the next game.';
  } else if (bad(dl)) {
    tone = 'bad'; title = 'Long sittings wear you down';
    body = `From your 4th game in a sitting on, your accuracy is ${pc(t.late.acc)} (vs ${pc(t.early.acc)} in your first three) and blunders go from ${t.early.blunders.toFixed(1)} to ${t.late.blunders.toFixed(1)} a game.`;
    tip = 'Cap your sittings at three games, then take a real break.';
  } else {
    tone = 'good'; title = 'No sign of tilt';
    body = `Your play holds up after losses${t.late.n >= MIN ? ' and late in a sitting' : ''}: accuracy ${pc(t.fresh.acc)} normally${t.after1.n >= MIN ? `, ${pc(t.after1.acc)} right after a loss` : ''}.`;
    tip = '';
  }
  const row = (label, a) => a.n ? `<tr><td>${label}</td><td>${a.n}</td><td>${pc(a.acc)}</td><td>${a.blunders.toFixed(1)}</td><td>${Math.round(a.score * 100)}%</td></tr>` : '';
  return `<div class="card insight ${tone} tiltcard"><h3>${toneIc(tone)}Tilt check: ${esc(title)}</h3><p>${esc(body)}</p>${tip ? `<div class="tip"><b>Try this:</b> ${esc(tip)}</div>` : ''}
    <details class="tilt-more"><summary>See the numbers</summary><table class="tilt-table"><thead><tr><th></th><th>Games</th><th>Accuracy</th><th>Blunders / game</th><th>Score</th></tr></thead><tbody>
    ${row('Fresh (first game, or after a win/draw)', t.fresh)}${row('Right after a loss', t.after1)}${row('After 2+ losses in a row', t.after2)}${row('Games 1–3 of a sitting', t.early)}${row('Game 4+ of a sitting', t.late)}
    </tbody></table><p class="small muted">From your engine-analyzed games. A sitting is games started less than 45 minutes apart.</p></details></div>`;
}
// Clock habits: where your time goes, and which mistakes come from the clock
function clockCard(c) {
  const sec = (x) => x === null ? '—' : x < 10 ? x.toFixed(1) + 's' : Math.round(x) + 's';
  const pc = (x) => Math.round(x * 100) + '%';
  const notes = [];
  if (c.usedBy15 !== null && c.used15n >= 6 && c.usedBy15 >= 0.45) notes.push({ bad: true, t: `You've used <b>${pc(c.usedBy15)}</b> of your clock by move 15.`, tip: 'Play the opening moves you know quickly and save your time for the middlegame.' });
  if (c.mistakes >= 8 && c.lowMistakes / c.mistakes >= 0.3) notes.push({ bad: true, t: `<b>${pc(c.lowMistakes / c.mistakes)}</b> of your mistakes come when you're low on time. You end up in time trouble in ${pc(c.lowShare)} of games${c.lowScore !== null ? ` and score ${pc(c.lowScore)} in them` : ''}.`, tip: 'Set a checkpoint: by move 20 you should still have about half your time.' });
  if (c.mistakes >= 8 && c.rushedMistakes / c.mistakes >= 0.25) notes.push({ bad: true, t: `<b>${pc(c.rushedMistakes / c.mistakes)}</b> of your mistakes are moves played in 3 seconds or less while you still had plenty of time.`, tip: 'Before every capture or check, and whenever the position changes a lot, take 10 seconds for a blunder check.' });
  if (c.fastBadRate !== null && c.slowBadRate !== null && c.fastMoves >= 40 && c.fastBadRate >= c.slowBadRate * 1.5 && c.fastBadRate - c.slowBadRate >= 0.02) notes.push({ bad: true, t: `With time on your clock, your quick moves (3s or less) are mistakes <b>${(c.fastBadRate * 100).toFixed(1)}%</b> of the time, vs <b>${(c.slowBadRate * 100).toFixed(1)}%</b> when you think longer.`, tip: '' });
  const bad = notes.some((n) => n.bad);
  const tip = (notes.find((n) => n.tip) || {}).tip;
  const label = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical' }[c.cls] || c.cls;
  const body = notes.length ? notes.map((n) => `<p>${n.t}</p>`).join('') : `<p>Your clock use looks healthy: you rarely get into time trouble, and your quick moves aren't where your mistakes come from.</p>`;
  return `<div class="card insight ${bad ? 'bad' : 'good'} clockcard"><h3>${toneIc(bad ? 'bad' : 'good')}Clock habits <span class="h-note">${c.games} ${label} games</span></h3>${body}${tip ? `<div class="tip"><b>Try this:</b> ${tip}</div>` : ''}
    <details class="tilt-more"><summary>See where your time goes</summary><table class="tilt-table"><thead><tr><th></th><th>Opening</th><th>Middlegame</th><th>Endgame</th></tr></thead><tbody>
      <tr><td>Average time per move</td><td>${sec(c.secPerMove.opening)}</td><td>${sec(c.secPerMove.middlegame)}</td><td>${sec(c.secPerMove.endgame)}</td></tr></tbody></table>
      <p class="small muted">Clock used by move 15: ${c.usedBy15 !== null ? pc(c.usedBy15) : '—'} · Games with time trouble: ${pc(c.lowShare)} · Mistakes in time trouble: ${c.mistakes ? pc(c.lowMistakes / c.mistakes) : '—'}</p></details></div>`;
}
// Small round status icon used on insight cards (same style as the board badges)
const TONE_ICON = {
  good: '<span class="tone-ic good" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>',
  bad: '<span class="tone-ic bad" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M8 3.6v5.2" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="8" cy="12" r="1.4" fill="#fff"/></svg></span>',
};
const toneIc = (t) => TONE_ICON[t === 'good' ? 'good' : 'bad'];
function renderHabits(H) {
  const el = $('t-habits');
  if (!H || !H.total) { el.innerHTML = `<div class="card"><h2>Habits</h2><p>No game history with dates was found, so habits can't be measured.</p></div>`; return; }
  let html = `<div class="card"><h2>Your habits</h2>
    <p class="muted small">Based on ${H.total} games${H.range && H.range.from ? ` from ${fmtDate(H.range.from)} to ${fmtDate(H.range.to)}` : ''}. Times are in your time zone (${esc(H.tz)}).</p>
    ${H.total < 100 ? `<p class="small">With ${H.total} games so far, only the strongest patterns can show up. Habits get sharper as your history grows. 100+ games is a good start.</p>` : ''}
  </div>`;
  if (H.now.length) html += nowCard(H.now);
  if (state.report && state.report.tilt) html += tiltCard(state.report.tilt);
  if (state.report && state.report.clock) html += clockCard(state.report.clock);
  if (H.insights.length) {
    html += H.insights.map((i) => `<div class="card insight ${i.text.tone}"><h3>${toneIc(i.text.tone)}${esc(i.text.title)}</h3><p>${esc(i.text.body)}</p>${i.text.tip ? `<div class="tip"><b>Try this:</b> ${esc(i.text.tip)}</div>` : ''}</div>`).join('');
  } else {
    html += `<div class="card"><p>No strong patterns found yet. Your results look about the same no matter when or how you play. The details are below.</p></div>`;
  }
  if (H.possible.length) {
    html += `<div class="card"><h3>Possible patterns</h3><p class="small muted">These lean one way but could still be chance. They'll firm up or disappear as you play more games.</p>
      ${H.possible.slice(0, 4).map((i) => `<p class="small ins-line">${toneIc(i.text.tone)}<span><b>${esc(i.text.title)}?</b> ${esc(i.text.body)}</span></p>`).join('')}</div>`;
  }
  for (const d of H.dimensions) {
    if (!d.rows.length) continue;
    html += `<div class="card half"><h3>${esc(d.title)}</h3>
      ${d.rows.map((r) => { const few = r.a.n < 12; const cls = r.sig ? (r.diff < 0 ? 'bad' : 'good') : r.maybe ? (r.diff < 0 ? 'bad maybe' : 'good maybe') : ''; return `<div class="hrow ${few ? 'few' : ''}"><span>${esc(r.label)}</span><div class="track"><div class="fill ${cls}" style="width:${Math.round(r.a.score * 100)}%"></div><div class="mid"></div></div><span class="n"><b>${Math.round(r.a.score * 100)}%</b> <span class="small muted">· ${r.a.n}</span></span></div>`; }).join('')}
      ${d.id === 'afterLoss' && H.requeue && H.requeue.a.n >= 12 ? `<p class="small muted">Starting a new game within 1 minute of a loss: ${Math.round(H.requeue.a.score * 100)}% over ${H.requeue.a.n} games, vs ${Math.round(H.requeue.b.score * 100)}% when you wait longer.</p>` : ''}
    </div>`;
  }
  html += `<div class="card"><p class="small muted"><b>How this works.</b> Bars show your score (wins + half of draws) with the number of games after the dot. The middle line marks 50%. A pattern is flagged in color only when it holds up after adjusting for your opponents' ratings and is unlikely to be chance. Lighter colors mark possible patterns. Faded rows have too few games to judge. "Sitting" means games played with less than 45 minutes between them.</p></div>`;
  el.innerHTML = html;
}

/* ---------- By date: everything from a chosen day through now (self-contained tab) ---------- */
const range = { from: '' }; // 'YYYY-MM-DD' (local)
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function daysAgo(n) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return isoDay(d); }
// local midnight of the picked day, written like PGN UTC dates ("YYYY.MM.DD HH:MM:SS") for comparisons
function rangeThreshold(day) {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(y, m - 1, d, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}.${p(t.getUTCMonth() + 1)}.${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
}
function gameDateStr(g) { const h = g.headers || {}; return (h.UTCDate || h.Date || '') + ' ' + (h.UTCTime || ''); }
function renderRange() {
  const el = $('t-range');
  if (!el.dataset.built) {
    el.dataset.built = '1';
    const picks = [['Last 7 days', 7], ['Last 30 days', 30], ['Last 3 months', 91], ['This year', null]];
    el.innerHTML = `<div class="card">
      <h2>Games since a date</h2>
      <p class="muted small">Pick a start date to see how you've played from then until now.</p>
      <div class="range-picks">${picks.map(([l, n]) => `<button type="button" class="btn ghost" data-days="${n === null ? 'year' : n}" style="padding:7px 12px;font-size:13px">${l}</button>`).join('')}</div>
      <div class="range-row"><div><label for="rangeFrom">From</label><input type="date" id="rangeFrom" max="${isoDay(new Date())}"></div></div>
    </div><div id="rangeOut"></div>`;
    el.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.days;
      setRange(v === 'year' ? `${new Date().getFullYear()}-01-01` : daysAgo(Number(v)));
    }));
    $('rangeFrom').addEventListener('change', (e) => { if (e.target.value) setRange(e.target.value); });
  }
  if (!range.from) setRange(daysAgo(30)); else renderRangeResults();
}
function setRange(day) {
  range.from = day;
  $('rangeFrom').value = day;
  bg.priorityFrom = rangeThreshold(day);
  if (bg.queue.length) sortQueue(); // analyze this period's games first
  renderRangeResults();
}
function renderRangeResults() {
  const out = $('rangeOut'); if (!out) return;
  const th = rangeThreshold(range.from);
  const games = [...bg.analysed.values()].filter((g) => gameDateStr(g) >= th);
  const inPeriod = [...bg.dates.values()].filter((d) => d >= th).length;
  const total = Math.max(inPeriod, games.length);
  const fromLabel = new Date(range.from + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const progress = total > games.length ? `<p class="small muted">${games.length.toLocaleString()} of ${total.toLocaleString()} games in this period analyzed so far. These are being analyzed first, and this page updates as they finish.</p>` : '';
  if (!games.length) {
    out.innerHTML = `<div class="card"><p>${total ? 'Games from this period are being analyzed now. Results will appear here shortly.' : `No games since ${esc(fromLabel)}${state.games && state.games.length ? ' in the games loaded' : ''}.`}</p>${progress}</div>`;
    return;
  }
  const r = buildReport(games);
  const all = state.report;
  const n = r.games, pct = (x) => Math.round(x);
  const delta = (v, base, higherIsBetter, fmt = (x) => x) => {
    if (!all || base === null || base === undefined || !isFinite(base)) return '';
    const d = v - base; if (Math.abs(d) < (fmt === pct ? 1 : 0.1)) return '<span class="delta">same as overall</span>';
    const good = higherIsBetter ? d > 0 : d < 0;
    return `<span class="delta ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmt === pct ? Math.abs(Math.round(d)) + ' pts' : Math.abs(d).toFixed(1)} vs overall</span>`;
  };
  const perA = all ? (k) => all.counts[k] / all.games : () => null;
  const phases = ['opening', 'middlegame', 'endgame'];
  const top = r.weaknesses.slice(0, 3);
  const worst = games.flatMap((g) => g.userMoves.filter((m) => m.cls === 'blunder').map((m) => ({ g, m }))).sort((a, b) => b.m.loss - a.m.loss).slice(0, 5);
  const ops = r.openings.slice(0, 8);
  out.innerHTML = `
    <div class="card">
      <h3>Since ${esc(fromLabel)}</h3>
      <p class="muted small">${n.toLocaleString()} game${n > 1 ? 's' : ''} analyzed</p>
      ${progress}
      <div class="tiles">
        <div class="tile"><div class="v">${r.record.win}–${r.record.draw}–${r.record.loss}</div><div class="k">Won–drawn–lost · ${pct(((r.record.win + r.record.draw / 2) / n) * 100)}% score</div></div>
        <div class="tile"><div class="v">${pct(r.accuracy)}%</div><div class="k">Accuracy ${all ? delta(r.accuracy, all.accuracy, true, pct) : ''}</div></div>
        <div class="tile"><div class="v">${(r.counts.blunder / n).toFixed(1)}</div><div class="k">Blunders / game ${delta(r.counts.blunder / n, perA('blunder'), false)}</div></div>
        <div class="tile"><div class="v">${(r.counts.mistake / n).toFixed(1)}</div><div class="k">Mistakes / game ${delta(r.counts.mistake / n, perA('mistake'), false)}</div></div>
      </div>
    </div>
    <div class="card half"><h3>Accuracy by game phase</h3>
      ${phases.map((p) => { const a = r.phase[p].avgAcc; if (a === null) return ''; return `<div class="bar"><span>${p[0].toUpperCase() + p.slice(1)}</span><div class="track"><div class="fill" style="width:${a.toFixed(0)}%"></div></div><b>${pct(a)}%</b></div>`; }).join('')}
    </div>
    <div class="card half"><h3>Biggest problems in this period</h3>
      ${top.length ? top.map((w) => { const theme = weaknessTheme(w); return `<div class="slip"><b>${esc(w.info.label)}</b> <span class="pill">${w.count}×</span><br><span class="small">${esc(w.info.tip)}</span><div class="actions">${themeLink(theme, 'Lichess: ' + (THEME_NAMES[theme] || theme))}</div></div>`; }).join('') : '<p class="small muted">No mistakes big enough to flag.</p>'}
    </div>
    ${worst.length ? `<div class="card ${ops.length ? 'half' : ''}"><h3>Worst moments</h3>${worst.map(({ g, m }) => `<div class="slip"><span class="pill blunder">blunder</span> ${esc(g.date || '')} vs ${esc(g.opponent)}, move ${Math.floor(m.i / 2) + 1}: you played <b>${esc(m.san)}</b>${m.bestSan ? `, best was <b>${esc(m.bestSan)}</b>` : ''}${g.link ? ` · <a href="${esc(g.link)}" target="_blank" rel="noopener">game ↗</a>` : ''}</div>`).join('')}</div>` : ''}
    ${ops.length ? `<div class="card ${worst.length ? 'half' : ''}"><h3>Openings in this period</h3><table class="optable"><tr><th>Opening</th><th>Side</th><th class="n">Games</th><th class="n">Score</th></tr>
      ${ops.map((o) => `<tr><td>${esc(o.family)}</td><td>${o.color === 'w' ? 'White' : 'Black'}</td><td class="n">${o.games}</td><td class="n">${Math.round(o.score * 100)}%</td></tr>`).join('')}</table></div>` : ''}`;
}

const egRef = (e) => ({ fen: e.fen, played: 'endgame' });
function endgameCard(r) {
  const list = (r.endgames || []).map((e) => ({ ...e, solved: prog.stateOf(egRef(e)) === 'solved' }));
  if (!list.length) return '';
  const left = list.filter((e) => !e.solved).length, wins = list.filter((e) => e.goal === 'win').length;
  const missed = list.filter((e) => ['due', 'later'].includes(prog.stateOf(egRef(e)))).length;
  return `<div class="card egcard"><div class="op-head"><div><h2>Endgame practice</h2><p class="muted small">${wins ? `${wins} winning endgame${wins === 1 ? '' : 's'} you didn't convert` : ''}${wins && list.length - wins ? ' and ' : ''}${list.length - wins ? `${list.length - wins} holdable endgame${list.length - wins === 1 ? '' : 's'} you lost` : ''}. Play them out against the engine until you get them right.</p></div>
    <div class="actions" style="margin:0;flex-wrap:wrap"><span class="small muted" style="flex-basis:100%">Engine: <b>${PR.egLevel() >= PR.EG_MAX ? 'Full Stockfish' : `${PR.EG_LEVELS[PR.egLevel()]} strength`}</b></span><button type="button" class="btn ${left ? '' : 'secondary'}" id="egAll">${left ? `Practice endgames (${left === list.length ? left : `${left} left of ${list.length}`})` : `All ${list.length} converted ✓`}</button>${missed ? `<button type="button" class="btn ghost" id="egMissed">Missed before (${missed})</button>` : ''}</div></div></div>`;
}
function wireEndgames(r) {
  const b = $('egAll'); if (!b) return;
  b.addEventListener('click', () => {
    const list = prog.order((r.endgames || []).map((e) => ({ ...e, solved: prog.stateOf(egRef(e)) === 'solved' })), (e) => prog.stateOf(egRef(e)));
    openEndgameBoard(list, 0);
  });
  const m = $('egMissed');
  if (m) m.addEventListener('click', () => {
    const list = prog.order((r.endgames || []).filter((e) => ['due', 'later'].includes(prog.stateOf(egRef(e)))), (e) => prog.stateOf(egRef(e)));
    openEndgameBoard(list, 0);
  });
}
function renderEndgames(r) {
  const el = $('t-endgames'); if (!el) return;
  const ph = r.phase || {};
  const pc = (x) => (x === null || x === undefined ? '—' : Math.round(x) + '%');
  const w = (r.weaknesses || []).find((x) => x.tag === 'endgameError');
  const kinds = {};
  if (w) w.examples.forEach((e) => { const t = e.m.endTheme || 'endgame'; kinds[t] = (kinds[t] || 0) + 1; });
  const kindList = Object.entries(kinds).sort((a, b) => b[1] - a[1]);
  let html = endgameCard(r) || `<div class="card"><h2>Endgame practice</h2><p class="muted">No slipped endgames found yet. As more of your games are analyzed, winning endgames you didn't convert show up here to practice.</p></div>`;
  html += `<div class="card"><h2>How you play endgames</h2>
    <div class="tiles"><div class="tile"><div class="v">${pc(ph.endgame && ph.endgame.avgAcc)}</div><div class="k">Endgame accuracy</div></div><div class="tile"><div class="v">${pc(ph.middlegame && ph.middlegame.avgAcc)}</div><div class="k">Middlegame accuracy</div></div></div>
    ${ph.endgame && ph.middlegame && ph.endgame.avgAcc !== null && ph.middlegame.avgAcc !== null ? `<p class="small muted" style="margin-top:8px">${ph.endgame.avgAcc + 2 < ph.middlegame.avgAcc ? 'You play endgames less accurately than middlegames, so endgame practice is worth your time.' : 'Your endgame accuracy holds up compared with your middlegames.'}</p>` : ''}
    ${kindList.length ? `<h3 style="margin-top:14px">Where your endgame mistakes happen</h3><ul class="small">${kindList.map(([t, n]) => `<li>${esc((THEME_NAMES[t] || t).replace(/^./, (c) => c.toUpperCase()))}: ${n} mistake${n === 1 ? '' : 's'} · ${themeLink(t, 'Practice on Lichess')}</li>`).join('')}</ul>` : ''}
  </div>`;
  el.innerHTML = html;
  wireEndgames(r);
}
function renderWeak(r) {
  const drillsLeft = (() => { try { return openingDrills(r).filter((d) => !d.solved).length; } catch (e) { return 0; } })();
  const egLeft = (r.endgames || []).filter((e) => prog.stateOf(egRef(e)) !== 'solved').length;
  let html = `<div class="card"><h2>Where to practice</h2><p class="muted small">Work on these spots with drills built from your own games.</p><div class="practice-links">
    <button type="button" class="btn secondary" data-go="openings">Openings${drillsLeft ? ` · ${drillsLeft} drill${drillsLeft === 1 ? '' : 's'}` : ''}</button>
    <button type="button" class="btn secondary" data-go="endgames">Endgames${egLeft ? ` · ${egLeft} to practice` : ''}</button>
    <button type="button" class="btn secondary" data-go="puzzles">Your puzzles</button></div></div>` + `<div class="card"><h2>Every pattern found</h2><p class="muted small">Ranked by how much win chance each pattern cost you in total. Only mistakes and blunders count here.</p></div>`;
  if (!r.weaknesses.length) html += `<div class="card"><p>No mistakes big enough to flag.</p></div>`;
  for (const w of r.weaknesses) {
    const theme = weaknessTheme(w);
    const ex = w.examples.slice().sort((a, b) => b.m.loss - a.m.loss).slice(0, 3);
    html += `<div class="card half">
      <h3>${esc(w.info.label)} <span class="pill">${w.count}×</span></h3>
      <p>${esc(w.info.tip)}</p>
      ${ex.map(({ g, m }) => `<div class="slip"><span class="pill ${m.cls}">${m.cls}</span> Move ${Math.floor(m.i / 2) + 1} vs ${esc(g.opponent)}: you played <b>${esc(m.san)}</b>${m.bestSan ? `, best was <b>${esc(m.bestSan)}</b>` : ''}${m.replySan && (w.tag === 'hanging' || w.tag === 'allowedFork' || w.tag === 'allowedMate' || w.tag === 'backRank') ? ` (they could answer <b>${esc(m.replySan)}</b>)` : ''}${g.link ? ` · <a href="${esc(g.link)}" target="_blank" rel="noopener">game ↗</a>` : ''}</div>`).join('')}
      <div class="actions"><button class="btn" data-pz="${esc(w.tag)}">Practice these</button>${themeLink(theme, 'Lichess: ' + (THEME_NAMES[theme] || theme))}</div>
    </div>`;
  }
  $('t-weak').innerHTML = html;
  $('t-weak').querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.go)));
  bindPzButtons($('t-weak'));
}

const drillRef = (d) => ({ fen: d.fen, played: 'drill:' + d.played });
function openingDrills(r) {
  const out = [];
  for (const o of r.openings) for (const g of o.slipGroups) if (g.best && g.best !== '?') out.push({ family: o.family, color: o.color, line: g.line, played: g.played, best: g.best, times: g.times, moveNo: g.moveNo, loss: g.loss, fen: g.fen, key: o.family + o.color + g.fen + g.played });
  // progress is kept with puzzle progress (and synced to the account): fixed ones go last
  const RANK = { new: 0, due: 1, later: 2, solved: 3 };
  for (const d of out) { d.state = prog.stateOf(drillRef(d)); d.solved = d.state === 'solved'; }
  return out.sort((a, b) => RANK[a.state] - RANK[b.state] || b.times - a.times || b.loss - a.loss);
}
// An opening drill as a puzzle: the whole line from move 1, then your usual slip as the key moment
function drillPuzzle(d) {
  const c = new Chess(), start = c.fen(), prior = [];
  const uci = (m) => m.from + m.to + (m.promotion || '');
  try { for (const san of d.line) prior.push(uci(c.move(san))); } catch (e) { return null; }
  let b, pl;
  try { b = new Chess(d.fen).move(d.best); pl = new Chess(d.fen).move(d.played); } catch (e) { return null; }
  if (!b || !pl) return null;
  return { drill: true, family: d.family, times: d.times, key: d.key, fen: d.fen, priorFen: start, prior,
    best: uci(b), bestSan: b.san, pv: [uci(b)], played: d.played, playedUci: uci(pl), replyPv: [],
    color: d.color, moveNo: d.moveNo, loss: d.loss, cls: d.loss >= 15 ? 'blunder' : d.loss >= 10 ? 'mistake' : 'inaccuracy', tags: [], opponent: '' };
}
function openDrillBoard(drills, start) {
  pz.drillList = drills.map(drillPuzzle).filter(Boolean);
  if (!pz.drillList.length) return;
  const want = drills[start] && drills[start].key;
  pz.queue = 'drills'; pz.filter = 'drills';
  if (pz.report) renderPzChips(pz.report);
  pz.list = pz.drillList;
  pz.idx = Math.max(0, pz.list.findIndex((p) => p.key === want));
  pz.train = 'openings';
  openTab('puzzles', { train: 'openings' });
  loadPuzzle();
}
// Endgames you let slip, played out on the training board against the engine
function egPuzzle(e) {
  return { endgame: true, fen: e.fen, color: e.color, goal: e.goal, evalText: e.evalText, opponent: e.opponent, moveNo: e.moveNo, date: e.date, link: e.link, outcome: e.outcome, tc: e.tc || null, left: e.left ?? null, key: e.key, played: 'endgame', best: null, pv: [], tags: [], cls: 'endgame' };
}
function openEndgameBoard(list, start = 0) {
  pz.egList = list.map(egPuzzle);
  if (!pz.egList.length) return;
  pz.queue = 'endgames'; pz.filter = 'endgames'; pz.list = pz.egList; pz.idx = start;
  pz.train = 'endgames';
  openTab('puzzles', { train: 'endgames' });
  loadPuzzle();
}
// Your repertoire (first 12 moves), built from your own games
function repertoireCard() {
  const games = state.games || [];
  if (!games.length) return '';
  const reps = ['w', 'b'].map((c) => REP.buildRepertoire(games, c)).filter((x) => x.cards.size);
  state.reps = reps;
  if (!reps.length) return '';
  const col = (rep) => {
    const s = REP.repSummary(rep), pct = s.cards ? Math.round((s.learned / s.cards) * 100) : 0, side = rep.color === 'w' ? 'White' : 'Black';
    const lines = rep.lines.slice(0, 40).map((l) => {
      const fixAt = new Set(l.cards.filter((k) => rep.cards.get(k).reason === 'fix').map((k) => rep.cards.get(k).san + '@' + rep.cards.get(k).ply));
      let n = 1, txt = '';
      l.moves.forEach((m, i) => { if (i % 2 === 0) txt += `<span class="mn">${n}.</span>`; const fix = fixAt.has(m + '@' + i); txt += `<span class="${fix ? 'rp-fix' : ''}"${fix ? ' title="Swapped in for your usual mistake"' : ''}>${esc(m)}</span> `; if (i % 2 === 1) n++; });
      return `<li>${l.name ? `<b>${esc(l.name)}</b><br>` : ''}<span class="rp-line">${txt}</span></li>`;
    }).join('');
    return `<div class="rep-col"><h3>As ${side}</h3>
      <p class="small muted">${s.cards} move${s.cards === 1 ? '' : 's'} to know in ${s.lines} line${s.lines === 1 ? '' : 's'}${s.fixes ? ` · ${s.fixes} fixed from your mistakes` : ''}</p>
      <div class="rep-bar" title="${s.learned} of ${s.cards} learned"><i style="width:${pct}%"></i></div>
      <p class="small muted" style="margin:4px 0 10px">${s.learned} learned · ${s.due} due · ${s.newN} new</p>
      <div class="actions">${s.newN ? `<button type="button" class="btn ${s.due ? 'secondary' : ''}" data-rep-learn="${rep.color}">Learn new moves</button>` : ''}${s.due ? `<button type="button" class="btn" data-rep-train="${rep.color}">Train ${s.due} due</button>` : ''}${!s.newN && !s.due ? `<span class="small">✓ All caught up. Come back later for reviews.</span>` : ''}${s.missed ? `<button type="button" class="btn ghost" data-rep-missed="${rep.color}">Missed before (${s.missed})</button>` : ''}</div>
      <details class="rep-lines"><summary>See your lines</summary><ol>${lines}</ol>${rep.lines.length > 40 ? `<p class="small muted">and ${rep.lines.length - 40} more</p>` : ''}${REP.editCount(rep.color) ? `<button type="button" class="linkbtn" data-rep-reset="${rep.color}">Undo my changes (${REP.editCount(rep.color)})</button>` : ''}</details></div>`;
  };
  return `<div class="card repcard"><h2>Your repertoire</h2><p class="muted small">Built from the moves you play in your first 12 moves, with your usual mistakes swapped for the better move (<span class="rp-fix">underlined</span>). Your opponent's moves are the replies they actually play against you. Learn new moves, then train the ones that are due.</p>
    <div class="rep-cols">${reps.map(col).join('')}</div></div>`;
}
function wireRepertoire() {
  const t = $('t-openings');
  const open = (color, mode) => { // mode: learn | train | missed
    const rep = (state.reps || []).find((x) => x.color === color); if (!rep) return;
    const lines = REP.sessionLines(rep, mode === 'learn' ? 'new' : mode === 'missed' ? 'missed' : 'due', mode === 'learn' ? 5 : 10);
    if (mode === 'missed') mode = 'train';
    // another move counts as fine (not a miss) when it's close to the best by the engine's look
    const altOk = async (fen, uci) => {
      const list = await topMoves(fen); if (!list || !list.length) return false;
      const pov = (x) => (fen.split(' ')[1] === 'w' ? winPctWhite(x) : 100 - winPctWhite(x));
      const hit = list.find((x) => x.move.slice(0, 4) === uci.slice(0, 4));
      return !!hit && pov(list[0]) - pov(hit) <= 2.5; // tighter than puzzles: early on most moves score close
    };
    REP.openTrainer(rep, lines, { mode, altOk, onClose: () => { if (state.report) renderOpenings(state.report); } });
  };
  t.querySelectorAll('[data-rep-learn]').forEach((b) => b.addEventListener('click', () => open(b.dataset.repLearn, 'learn')));
  t.querySelectorAll('[data-rep-train]').forEach((b) => b.addEventListener('click', () => open(b.dataset.repTrain, 'train')));
  t.querySelectorAll('[data-rep-missed]').forEach((b) => b.addEventListener('click', () => open(b.dataset.repMissed, 'missed')));
  t.querySelectorAll('[data-rep-reset]').forEach((b) => b.addEventListener('click', () => { REP.resetEdits(b.dataset.repReset); renderOpenings(state.report); }));
}
function renderOpenings(r) {
  const drills = openingDrills(r);
  let html = `<div class="card"><div class="op-head"><div><h2>Your openings</h2><p class="muted small">"Leaves the opening" is your average engine standing after move 10. Tap an opening to see where you go wrong.</p></div>${drills.length ? (() => { const left = drills.filter((d) => !d.solved).length; return `<button type="button" class="btn ${left ? '' : 'secondary'}" id="drillAll">${left ? `Drill your opening mistakes (${left === drills.length ? left : `${left} left of ${drills.length}`})` : `All ${drills.length} opening drills fixed ✓`}</button>`; })() : ''}</div></div>`;
  for (const col of ['w', 'b']) {
    const ops = r.openings.filter((o) => o.color === col);
    if (!ops.length) continue;
    html += `<div class="card half"><h2>As ${col === 'w' ? 'White' : 'Black'}</h2>`;
    for (const o of ops) {
      const standing = o.wpOut >= 58 ? '<span style="color:var(--good)">better</span>' : o.wpOut <= 42 ? '<span style="color:var(--blunder)">worse</span>' : 'about equal';
      const lichessName = o.family.replace(/[^A-Za-z0-9'\- ]/g, '').trim().replace(/\s+/g, '_');
      html += `<details class="op"><summary><span><b>${esc(o.family)}</b><br><span class="small muted">${o.games} game${o.games > 1 ? 's' : ''} · ${o.w}W ${o.d}D ${o.l}L · leaves the opening ${standing}</span></span><span class="score">${Math.round(o.score * 100)}%</span></summary>
        <div style="margin-top:8px">
        ${o.slipGroups.length ? o.slipGroups.slice(0, 4).map((s) => `<div class="slip">
            <span class="pill ${s.loss >= 15 ? 'blunder' : s.loss >= 10 ? 'mistake' : 'inaccuracy'}">${s.times > 1 ? s.times + '× ' : ''}move ${s.moveNo}</span>
            After <span class="small">${esc(lineToText(s.line).slice(-80))}</span>: you played <b>${esc(s.played)}</b>, stronger is <b>${esc(s.best)}</b>.
            <button type="button" class="linkbtn" data-drill="${esc(o.family + o.color + s.fen + s.played)}">${prog.stateOf(drillRef({ fen: s.fen, played: s.played })) === 'solved' ? 'Fixed ✓' : 'Drill'}</button> · <a href="https://lichess.org/analysis/${esc(s.fen.replace(/ /g, '_'))}" target="_blank" rel="noopener">Explore ↗</a>
          </div>`).join('') : '<p class="small muted">No early slips — your opening play here is solid.</p>'}
        <div class="actions"><a class="btn secondary" href="https://lichess.org/opening/${encodeURIComponent(lichessName)}" target="_blank" rel="noopener">Opening theory ↗</a></div>
        </div></details>`;
    }
    html += `</div>`;
  }
  $('t-openings').innerHTML = repertoireCard() + html;
  wireRepertoire();

  if ($('drillAll')) $('drillAll').addEventListener('click', () => openDrillBoard(drills, 0)); // unfixed ones come first
  $('t-openings').querySelectorAll('[data-drill]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const i = drills.findIndex((d) => d.key === b.dataset.drill);
    openDrillBoard(drills, Math.max(0, i));
  }));
}

/* ---------- which time controls puzzles and endgames come from (bullet is off by default) ---------- */
const TC_LIST = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classical'], ['daily', 'Daily']];
let pzTcOff = new Set((() => { try { const v = JSON.parse(localStorage.getItem('wsc-pz-tc-off')); return Array.isArray(v) ? v : ['bullet']; } catch (e) { return ['bullet']; } })());
function applyTc(r) {
  if (!r) return r;
  if (!r.puzzlesAll) { r.puzzlesAll = r.puzzles || []; r.endgamesAll = r.endgames || []; }
  const ok = (x) => !x.tcls || !pzTcOff.has(x.tcls);
  const pz = r.puzzlesAll.filter(ok);
  // nothing left (say, someone who only plays bullet): show everything rather than an empty page
  r.tcFallback = !pz.length && r.puzzlesAll.length > 0;
  r.puzzles = r.tcFallback ? r.puzzlesAll : pz;
  r.endgames = r.tcFallback ? r.endgamesAll : r.endgamesAll.filter(ok);
  return r;
}
const buildReport = (games) => applyTc(buildFullReport(games));
function setTcOff(cls, off) {
  if (off) pzTcOff.add(cls); else pzTcOff.delete(cls);
  try { localStorage.setItem('wsc-pz-tc-off', JSON.stringify([...pzTcOff])); } catch (e) { /* ignore */ }
  const r = state.report; if (!r) return;
  applyTc(r); pz.all = r.puzzles;
  renderEndgames(r); renderWeak(r); renderDailyCard();
  setPzFilter(true);
}

/* ---------- puzzles ---------- */
const pz = { list: [], all: [], idx: 0, filter: 'next', themes: new Set((() => { try { return JSON.parse(localStorage.getItem('wsc-pz-themes') || '[]'); } catch (e) { return []; } })()), session: new Map(), report: null, chess: null, done: false, line: null, base: 0, view: 0, mode: 'solve' };
// Test hook: open the page with ?dev and the test scripts in dev/ can read the puzzle state
if (/[?&]dev\b/.test(location.search)) window.__cc = { pz, state, get both() { return pzBoth; }, refresh() { applyTc(state.report); renderEndgames(state.report); renderOpenings(state.report); }, rebuild() { updatePuzzles(state.report); } };
const pkey = (p) => p.fen + '|' + p.best;
function renderPuzzles(r) {
  pz.all = r.puzzles; pz.report = r; pz.session = new Map();
  seedRating(r);
  if (pzSrc.ext) EXT.prefetch(PR.targetLevel());
  if (pz.train === 'analysis') { renderPzChips(r); return; } // don't pull you off the analysis board
  pz.queue = 'next';
  renderPzChips(r);
  setPzFilter();
}
// New puzzles arrived from background analysis: keep the current puzzle on screen
function updatePuzzles(r) {
  const cur = pz.list[pz.idx];
  pz.all = r.puzzles; pz.report = r;
  renderPzChips(r);
  pz.list = pzFiltered();
  const k = cur ? pz.list.findIndex((p) => pkey(p) === pkey(cur)) : -1;
  if (k >= 0) { pz.idx = k; updateMeta(); } else { pz.idx = 0; loadPuzzle(); }
}
// Where a puzzle stood when this visit started (so solving one doesn't reshuffle the list under you)
const pzState = (p) => pz.session.get(prog.puzzleKey(p)) ?? prog.stateOf(p);
const pzOpen = (p) => pzState(p) !== 'solved';
// Daily 5 progress beside the list switch: five dots, a flame once today's five are done
function renderPzDaily() {
  const d = daily.getDaily();
  document.querySelectorAll('.pz-daily').forEach((el) => { el.innerHTML = `<span class="daily-dots sm" aria-hidden="true">${Array.from({ length: d.goal }, (_, i) => `<i class="${i < d.n ? 'on' : ''}"></i>`).join('')}</span>${d.finishedToday && d.streak ? `<span class="streak">${FLAME}${d.streak}</span>` : `<span>${d.n}/${d.goal} today</span>`}`;
  el.title = d.finishedToday ? `Daily 5 done${d.streak ? ` · ${d.streak}-day streak` : ''}` : 'Daily 5: your first five puzzles today from Up next'; });
  renderPzRating();
}
// Your puzzle rating, small: "1520 ▲". Right after a puzzle it shows the change ("+14") for a moment.
let ratingFlash = null;
function renderPzRating(change) {
  const g = PR.getRating();
  if (typeof change === 'number' && change) { ratingFlash = change; clearTimeout(renderPzRating.t); renderPzRating.t = setTimeout(() => { ratingFlash = null; renderPzRating(); }, 2600); }
  const arrow = g.trend >= 5 ? '<i class="up" aria-label="trending up">▲</i>' : g.trend <= -5 ? '<i class="down" aria-label="trending down">▼</i>' : '';
  const html = ratingFlash ? `<span class="chg ${ratingFlash > 0 ? 'up' : 'down'}">${ratingFlash > 0 ? '+' : ''}${ratingFlash}</span>` : `${g.r}${g.settled ? '' : '?'}${arrow}`;
  const title = `Puzzle rating ${g.r}${g.settled ? '' : ' (still settling)'} · ${g.n} rated puzzle${g.n === 1 ? '' : 's'}${g.trend ? ` · ${g.trend > 0 ? '+' : ''}${g.trend} over the last 10` : ''}`;
  document.querySelectorAll('.pz-daily').forEach((el) => {
    let c = el.querySelector('.pz-rating');
    if (!c) { c = document.createElement('span'); c.className = 'pz-rating'; el.prepend(c); }
    c.innerHTML = html; c.title = title;
  });
}
PR.onRatingChange((ch) => renderPzRating(ch));
// Which puzzles: a three-way switch (up next / to review / solved) plus one theme dropdown
function renderPzChips(r) {
  const open = r.puzzles.filter(pzOpen);
  const review = r.puzzles.filter((p) => ['due', 'later'].includes(pzState(p)));
  const due = review.filter((p) => pzState(p) === 'due').length;
  const solved = r.puzzles.length - open.length;
  if (pz.queue === 'review') pz.queue = 'next'; // the Review list is gone: missed puzzles live in Up next
  const q = pz.queue || 'next';
  const btn = (k, label, n) => `<button type="button" data-q="${k}" class="${q === k ? 'on' : ''}">${label}<small>${typeof n === 'number' ? n.toLocaleString() : n}</small></button>`;
  $('pzQueue').innerHTML = btn('next', 'Up next', open.length) + btn('solved', 'Solved', solved);
  $('pzThemes').classList.toggle('hidden', q === 'drills');
  renderPzDaily();
  $('pzQueue').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pz.queue = b.dataset.q; setPzFilter(); pzmSheet(false); }));
  const pool = q === 'solved' ? r.puzzles.filter((p) => !pzOpen(p)) : open;
  const tags = {};
  pool.forEach((p) => (p.tags || []).forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
  const lowN = pool.filter((p) => p.clock && p.clock.low).length;
  const opts = [];
  if (lowN) opts.push(['lowtime', 'Low on time', lowN]);
  Object.entries(tags).sort((a, b) => b[1] - a[1]).forEach(([t, n]) => opts.push([t, TAGS[t]?.label || t, n]));
  for (const t of pz.themes) if (t !== 'missed' && !opts.some((o) => o[0] === t)) opts.push([t, t === 'lowtime' ? 'Low on time' : (TAGS[t]?.label || t), 0]);
  const missedN = review.length + extMissed().filter((p) => ['due', 'later'].includes(pzState(p))).length;
  if (q !== 'solved' && (missedN || pz.themes.has('missed'))) opts.push(['missed', 'Missed before', missedN]); // last, below a line
  const box = $('pzThemes');
  const wasOpen = box.open, scroll = box.querySelector('.pzthemes-panel')?.scrollTop || 0;
  const label = !pz.themes.size ? 'All themes' : pz.themes.size === 1 ? (opts.find((o) => pz.themes.has(o[0])) || [0, 'Theme'])[1] : `${pz.themes.size} themes`;
  const on = TC_LIST.filter(([k]) => !pzTcOff.has(k) && (r.puzzlesAll || []).some((p) => p.tcls === k)).map((x) => x[1]);
  const tcNote = r.tcFallback || !pzTcOff.size || !(r.puzzlesAll || []).some((p) => pzTcOff.has(p.tcls)) ? '' : pzTcOff.size === 1 && pzTcOff.has('bullet') ? 'No bullet' : on.join(', ');
  box.innerHTML = `<summary><span>${esc(label)}${tcNote ? `<span class="muted"> · ${esc(tcNote)}</span>` : ''}</span><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>
    <div class="pzthemes-panel">
      ${tcSection(r)}
      <div class="pzthemes-head"><button type="button" class="linkbtn" data-all>Select all</button><button type="button" class="linkbtn" data-clear>Clear</button></div>
      ${opts.filter((o) => o[0] !== 'missed').map(([v, l, n]) => `<label class="pzcheck"><input type="checkbox" value="${esc(v)}" ${pz.themes.has(v) ? 'checked' : ''}><span>${esc(l)}</span><small>${n.toLocaleString()}</small></label>`).join('')}
      ${q !== 'solved' ? `<div class="pzsrc"><div class="pztc-k">Puzzles from</div>
        <label class="pzcheck"><input type="checkbox" data-src="own" ${pzSrc.own ? 'checked' : ''}><span>Your games</span><small>${open.length.toLocaleString()}</small></label>
        <label class="pzcheck"><input type="checkbox" data-src="ext" ${pzSrc.ext ? 'checked' : ''}><span>Practice puzzles</span><small>${pzSrc.own ? `1 in ${extEvery()}` : 'all'}</small></label></div>` : ''}
      ${opts.filter((o) => o[0] === 'missed').map(([v, l, n]) => `<label class="pzcheck pzcheck-missed"><input type="checkbox" value="${esc(v)}" ${pz.themes.has(v) ? 'checked' : ''}><span>${esc(l)}</span><small>${n.toLocaleString()}</small></label>`).join('')}
      <p class="small muted" style="margin:6px 2px 0">No boxes checked shows every theme.</p>
    </div>`;
  box.open = wasOpen; box.querySelector('.pzthemes-panel').scrollTop = scroll;
  box.querySelectorAll('[data-tc]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); setTcOff(b.dataset.tc, !pzTcOff.has(b.dataset.tc)); }));
  box.querySelectorAll('input[type=checkbox]:not([data-src])').forEach((c) => c.addEventListener('change', () => { if (c.checked) pz.themes.add(c.value); else pz.themes.delete(c.value); saveThemes(); setPzFilter(true); }));
  box.querySelectorAll('input[data-src]').forEach((c) => c.addEventListener('change', () => {
    pzSrc[c.dataset.src] = c.checked;
    if (!pzSrc.own && !pzSrc.ext) pzSrc[c.dataset.src === 'own' ? 'ext' : 'own'] = true; // keep at least one on
    try { localStorage.setItem('wsc-pz-src', JSON.stringify(pzSrc)); } catch (e) { /* ignore */ }
    extMissedCache = null; pz.sinceExt = 0;
    if (pzSrc.ext) EXT.prefetch(PR.targetLevel()).then(() => setPzFilter(true)); else setPzFilter(true);
  }));
  box.querySelector('[data-all]').addEventListener('click', () => { opts.forEach((o) => { if (o[0] !== 'missed') pz.themes.add(o[0]); }); saveThemes(); setPzFilter(true); });
  box.querySelector('[data-clear]').addEventListener('click', () => { pz.themes.clear(); saveThemes(); setPzFilter(true); });
}
// Time-control toggles at the top of the themes panel: only the formats you actually have games in
function tcSection(r) {
  const all = r.puzzlesAll || r.puzzles, n = {};
  all.forEach((p) => { if (p.tcls && pzOpen(p)) n[p.tcls] = (n[p.tcls] || 0) + 1; });
  const have = TC_LIST.filter(([k]) => n[k] || all.some((p) => p.tcls === k));
  if (have.length < 2) return '';
  return `<div class="pztc"><div class="pztc-k">Time controls</div><div class="pztc-row">${have.map(([k, l]) => `<button type="button" data-tc="${k}" class="${pzTcOff.has(k) && !r.tcFallback ? '' : 'on'}" aria-pressed="${!pzTcOff.has(k)}">${l}<small>${(n[k] || 0).toLocaleString()}</small></button>`).join('')}</div>
    ${r.tcFallback ? '<p class="small muted" style="margin:6px 2px 0">All your games are in the formats you turned off, so those are showing.</p>' : pzTcOff.has('bullet') && have.some(([k]) => k === 'bullet') ? '<p class="small muted" style="margin:6px 2px 0">Bullet is off by default: those slips are mostly about the clock.</p>' : ''}</div>`;
}
function saveThemes() { try { localStorage.setItem('wsc-pz-themes', JSON.stringify([...pz.themes])); } catch (e) { /* ignore */ } }
function pzFiltered() {
  const q = pz.queue || 'next';
  if (q === 'analysis') return pz.anItem ? [pz.anItem] : [];
  if (q === 'drills') return pz.drillList || [];
  if (q === 'endgames') return pz.egList || [];
  const vs = verStore();
  const real = (p) => { const v = vs[prog.puzzleKey(p)]; return !v || v.ok !== false; };
  const base = (pzSrc.own ? pz.all : []).concat(q === 'next' ? extMissed() : []);
  const cur = pz.list && pz.list[pz.idx];
  const doneNow = (p) => p !== cur && pz.attempted && pz.attempted.has(prog.puzzleKey(p)) && prog.stateOf(p) === 'solved';
  let list = q === 'solved' ? pz.all.filter((p) => !pzOpen(p)) : base.filter((p) => pzOpen(p) && !doneNow(p));
  if (q !== 'solved') list = list.filter(real);
  // "Missed puzzles" narrows to ones you got wrong before; among the other themes, any checked one matches
  const isMissed = (p) => ['due', 'later'].includes(pzState(p));
  if (pz.themes.has('missed') && q !== 'solved') list = list.filter(isMissed);
  const th = [...pz.themes].filter((t) => t !== 'missed');
  if (th.length) list = list.filter((p) => (th.includes('lowtime') && p.clock && p.clock.low) || (p.tags || []).some((t) => th.includes(t)));
  if (q === 'solved') return list;
  const out = prog.order(list, pzState);
  return q === 'next' ? byLevel(out) : out;
}
/* ---------- practice puzzles from outside your games (Lichess puzzle database, CC0) ---------- */
// Mixed into Up next: 1 in 5 while you have few puzzles of your own, 1 in 10 once you have plenty.
// "Puzzles from" in the themes list turns either source off. Ones you miss come back like your own.
let pzSrc = (() => { try { const v = JSON.parse(localStorage.getItem('wsc-pz-src')); return v && (v.own || v.ext) ? { own: v.own !== false, ext: v.ext !== false } : { own: true, ext: true }; } catch (e) { return { own: true, ext: true }; } })();
const TAG_THEMES = Object.fromEntries(Object.entries(TAGS).filter(([, v]) => v.theme && !['middlegame', 'opening', 'endgame'].includes(v.theme)).map(([k, v]) => [k, v.theme]));
const EXT_MISSED_KEY = 'wsc-ext-missed';
function extMissedRows() { try { return JSON.parse(localStorage.getItem(EXT_MISSED_KEY) || '[]'); } catch (e) { return []; } }
function rememberExtMiss(p) { if (!p.row) return; const rows = extMissedRows().filter((x) => x[0] !== p.row[0]); rows.push(p.row); try { localStorage.setItem(EXT_MISSED_KEY, JSON.stringify(rows.slice(-300))); } catch (e) { /* full */ } }
let extMissedCache = null;
function extMissed() { if (!pzSrc.ext) return []; if (!extMissedCache) extMissedCache = extMissedRows().map((x) => EXT.toPuzzle(x, TAG_THEMES)).filter(Boolean); return extMissedCache; }
function extEvery() { if (!pzSrc.own) return 1; const fresh = (pz.all || []).filter((p) => prog.stateOf(p) === 'new').length; return fresh < 150 ? 5 : 10; }
function pickExt() {
  if (!pzSrc.ext || pz.themes.has('missed')) return null;
  const th = [...pz.themes].filter((t) => t !== 'missed' && t !== 'lowtime');
  if (pz.themes.size && !th.length) return null; // only "Low on time" checked: that's about your games
  const only = th.length ? th.map((t) => TAG_THEMES[t]).filter(Boolean) : null;
  if (only && !only.length) return null;
  const weak = ((state.report && state.report.weaknesses) || []).slice(0, 4).map((w) => TAG_THEMES[w.tag]).filter(Boolean);
  pz.extSeen = pz.extSeen || new Set();
  const p = EXT.pick(PR.targetLevel(), { wantThemes: weak, onlyThemes: only, tagThemes: TAG_THEMES, tried: (row) => pz.extSeen.has(row[0]) || !!prog.get({ ext: true, lid: row[0] }) });
  if (p) pz.extSeen.add(p.lid);
  EXT.prefetch(PR.targetLevel()); // keep the next bands ready
  return p;
}
// On Next: time for a practice puzzle? (puts it at position i)
// Never show a puzzle you saw in your last 25: bring the next unseen one forward (or a practice puzzle)
function avoidRecent(i) {
  const recent = new Set((pz.recent || []).slice(-25)), seen = (p) => p && recent.has(prog.puzzleKey(p));
  if (!seen(pz.list[i])) return;
  const j = pz.list.findIndex((p, x) => x > i && !seen(p));
  if (j > i) { const [p] = pz.list.splice(j, 1); pz.list.splice(i, 0, p); return; }
  if (pzSrc.ext && (pz.queue || 'next') === 'next') { const e = pickExt(); if (e) pz.list.splice(i, 0, e); }
}
function maybeExt(i) {
  if (!pzSrc.ext || (pz.queue || 'next') !== 'next') return;
  pz.sinceExt = (pz.sinceExt || 0) + 1;
  if (pz.sinceExt < extEvery() && i < pz.list.length) return;
  const e = pickExt(); if (!e) return;
  pz.list.splice(i, 0, e); pz.sinceExt = 0;
}

/* ---------- difficulty: serve new puzzles near your level ---------- */
// Your own puzzles have no rating, so estimate one: your rating in that game, then easier for a loose piece
// or a mate in 1, harder for quiet moves, long lines, subtle slips and positions with only one good move.
const diffCache = new Map();
function pzDifficulty(p) {
  if (p.ext) return { r: p.rating, rd: p.rd || 80 };
  const k = prog.puzzleKey(p) + (p.verified ? '|v' : '');
  if (diffCache.has(k)) return diffCache.get(k);
  const t = new Set(p.tags || []), san = p.bestSan || '';
  let d = 0;
  if (t.has('hanging')) d -= 150;
  if (t.has('quiet') || (!san.includes('x') && !san.includes('+') && !san.includes('#'))) d += 150;
  if (p.mateIn) d += p.mateIn === 1 ? -150 : 80 * (p.mateIn - 1);
  if (p.cls === 'blunder') d -= 60; else if (p.cls === 'inaccuracy') d += 120;
  if ((p.pv || []).length >= 5) d += 80;
  if (p.verified && typeof p.verified.gap === 'number') d += p.verified.gap >= 25 ? -60 : p.verified.gap < 8 ? 60 : 0;
  if (p.drill) d -= 100;
  // a position you actually got wrong in a game is harder than its numbers suggest: rate it well above that
  // game's rating, and as uncertain (so one result moves your rating less)
  const base = (p.elo || PR.getRating().r - 150) + 300;
  const v = { r: Math.max(500, Math.min(2800, Math.round(base + d))), rd: 250 };
  diffCache.set(k, v);
  return v;
}
// New puzzles closest to the level you're at come first; missed ones stay at the back
function byLevel(list) {
  const tgt = PR.targetLevel(), isNew = (p) => pzState(p) === 'new' && !(pz.attempted && pz.attempted.has(prog.puzzleKey(p)));
  const fresh = list.filter(isNew).map((p) => [Math.abs(pzDifficulty(p).r - tgt), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return fresh.concat(list.filter((p) => !isNew(p)));
}
// Your rating moved: re-pick what comes next (from the puzzle about to load onward)
function reorderFrom(i) { if ((pz.queue || 'next') !== 'next' || i >= pz.list.length) return; pz.list = pz.list.slice(0, i).concat(byLevel(pz.list.slice(i))); }
// Seed the rating from your game rating (median of your recent non-bullet games)
function seedRating(r) {
  const elos = (r.puzzlesAll || r.puzzles || []).filter((p) => p.elo && p.tcls !== 'bullet').map((p) => p.elo);
  const all = elos.length ? elos : (r.puzzlesAll || r.puzzles || []).filter((p) => p.elo).map((p) => p.elo);
  if (!all.length) return;
  all.sort((a, b) => a - b);
  PR.seedFromGames(all[Math.floor(all.length / 2)]);
}
// keep: changing themes or time controls leaves the puzzle on screen if it still fits (no board flash on every tap)
function setPzFilter(keep = false) {
  const cur = pz.list[pz.idx];
  pz.filter = (pz.queue || 'next') + ':' + [...pz.themes].sort().join(',');
  if (pz.report) renderPzChips(pz.report);
  pz.list = pzFiltered();
  if ((pz.queue || 'next') === 'next' && pzSrc.ext && (!pzSrc.own || !pz.list.length)) {
    if (keep && cur && cur.ext && !pz.list.includes(cur)) pz.list.unshift(cur);
    else { const e = pickExt(); if (e) pz.list.unshift(e); else if (!setPzFilter.waiting) { setPzFilter.waiting = true; EXT.prefetch(PR.targetLevel()).then(() => { setPzFilter.waiting = false; setPzFilter(); }); } }
  }
  const k = keep && cur ? pz.list.findIndex((p) => pkey(p) === pkey(cur)) : -1;
  if (k >= 0) { pz.idx = k; updateMeta(); return; }
  pz.idx = 0; loadPuzzle();
}
document.addEventListener('click', (e) => { const b = $('pzThemes'); if (document.querySelector('.pz-side.sheet-open')) return; if (b && b.open && e.target.isConnected && !b.contains(e.target)) b.open = false; }); // in the phone sheet the list stays open
document.addEventListener('keydown', (e) => { const b = $('pzThemes'); if (e.key === 'Escape' && b && b.open) { b.open = false; b.querySelector('summary').focus(); } });

// Remember the result once per puzzle per visit
function pzRecord(p, result) {
  const k = prog.puzzleKey(p);
  if (pz.recorded) return;
  pz.recorded = true; pz.missedNow = result === 'missed';
  logPuzzle();
  (pz.attempted = pz.attempted || new Set()).add(k);
  if (result === 'missed' && p.ext) { rememberExtMiss(p); extMissedCache = null; }
  if (result === 'missed' && !p.drill && !p.endgame) pz.session.set(k, 'later'); // missed: back of the list, even when it refreshes
  else if (!pz.session.has(k)) pz.session.set(k, prog.stateOf(p));
  const d = !p.drill && !p.endgame && (pz.queue || 'next') === 'next' ? daily.markDone(k) : { completed: false }; // first five from Up next count
  const firstTry = !prog.get(p);
  prog.record(p, result);
  // your rating moves on a first try only (like Lichess), and not for positions that turned out not to be mistakes
  // after a hint the puzzle doesn't count for your rating at all (no loss, no gain)
  if (firstTry && !pz.hinted && !p.drill && !p.endgame && !p.analysis && !(p.verified && p.verified.ok === false)) { const df = pzDifficulty(p); PR.rate(df.r, df.rd, result === 'clean'); }
  if (d.completed) setTimeout(() => {
    const f = $('pzFeedback'); if (!f) return;
    const n = document.createElement('div'); n.className = 'daily-done';
    n.innerHTML = `${FLAME}<b>Daily 5 complete!</b> ${d.streak > 1 ? `${d.streak}-day streak.` : 'Streak started.'} Come back tomorrow for five more.`;
    f.appendChild(n);
  }, 60);
}
prog.onProgressChange(() => {
  if (!pz.report) return;
  // Progress arrived from the account before you started: put the queue in the right order
  if (!pz.session.size && pz.mode === 'solve' && !pz.recorded && pz.view === pz.base) { setPzFilter(); return; }
  renderPzChips(pz.report); updateScore();
});
function dests(chess) {
  const d = new Map();
  for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); }
  return d;
}
/* ---------- puzzle engine: its own worker, so answers never wait behind background analysis ---------- */
let pzEnginePromise = null, pzQueue = Promise.resolve();
function puzzleEngine() {
  if (!pzEnginePromise) {
    pzEnginePromise = (async () => {
      let lastErr;
      for (const url of await engineCandidates()) {
        const e = new Engine(url);
        try { await Promise.race([e.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('Engine start timeout')), 20000))]); return e; }
        catch (err) { lastErr = err; e.terminate(); }
      }
      throw lastErr || new Error('No engine available');
    })();
    pzEnginePromise.catch(() => { pzEnginePromise = null; });
  }
  return pzEnginePromise;
}
// One job at a time on the puzzle engine
function pzRun(fn) { const r = pzQueue.then(async () => fn(await puzzleEngine())); pzQueue = r.catch(() => {}); return r; }
const pzScores = new Map(); // fen -> promise of top moves
function topMoves(fen) {
  if (!pzScores.has(fen)) {
    const pr = pzRun((e) => e.analyseMulti(fen, 450, 8));
    pr.catch(() => pzScores.delete(fen));
    pzScores.set(fen, pr);
    if (pzScores.size > 60) pzScores.delete(pzScores.keys().next().value);
  }
  return pzScores.get(fen);
}

/* ---------- puzzle state: a line of positions you can step through ---------- */
// pz.line: [{ fen, san, lm, uci }] — game moves before the puzzle, the puzzle position (pz.base), then moves after.
// pz.mode: 'solve' (find the move) | 'review' (done: step through, or keep playing against the engine)
let pzToken = 0;
function userColor(p) { return p.color === 'w' ? 'white' : 'black'; }
function buildLine(p) {
  const line = [];
  let c;
  try { c = new Chess(p.priorFen || p.fen); } catch (e) { c = new Chess(p.fen); }
  line.push({ fen: c.fen(), san: null, lm: null });
  for (const u of p.prior || []) {
    let mv = null;
    try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { /* bad data */ }
    if (!mv) break;
    line.push({ fen: c.fen(), san: mv.san, lm: [mv.from, mv.to], uci: u, color: mv.color });
  }
  if (line[line.length - 1].fen.split(' ').slice(0, 4).join(' ') !== p.fen.split(' ').slice(0, 4).join(' ')) return [{ fen: p.fen, san: null, lm: null }];
  return line;
}
// Add moves (UCI) after index `from`; returns the new last index
function appendUcis(from, ucis) {
  pz.line = pz.line.slice(0, from + 1);
  const c = new Chess(pz.line[from].fen);
  for (const u of ucis) {
    let mv = null;
    try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { /* stop */ }
    if (!mv) break;
    pz.line.push({ fen: c.fen(), san: mv.san, lm: [mv.from, mv.to], uci: u, color: mv.color, captured: mv.captured });
  }
  if (pz.moveBadges) for (const [k, b] of [...pz.moveBadges]) if (!pz.line[k] || pz.line[k].uci !== b.uci) pz.moveBadges.delete(k);
  return pz.line.length - 1;
}
// After a puzzle: does the engine play the opponent, or do you move both sides?
let pzBoth = false;
// after a puzzle you move both sides unless you pick Engine (endgame practice always has the engine play the other side)
const prefBoth = () => { try { return localStorage.getItem('wsc-pz-opp') !== 'engine'; } catch (e) { return true; } };
pzBoth = prefBoth();
function canMoveAt(i) {
  const p = pz.list[pz.idx];
  if (!p || i < pz.base) return false;
  if (p.analysis) return !nodeEnd(i);
  if (p.endgame && pz.egClock && pz.egClock.flagged) return false; // out of time: failed, only Try again from here
  const turn = pz.line[i].fen.split(' ')[1];
  if (pz.mode === 'solve') return turn === p.color && i === pz.base && pz.line.length - 1 === pz.base;
  if (!pzBoth && turn !== p.color && i <= pz.base) return false; // past the puzzle move you can move the other side's pieces too
  return !nodeEnd(i);
}
// How the game ends at pz.line[i], if it does: checkmate, stalemate, not enough material,
// the same position three times (counted along the line, game moves included) or the 50-move rule
const posKey = (fen) => fen.split(' ').slice(0, 4).join(' ');
function nodeEnd(i) {
  const node = pz.line && pz.line[i]; if (!node) return null;
  const c = new Chess(node.fen);
  if (c.isCheckmate()) return 'checkmate';
  if (c.isStalemate()) return 'stalemate';
  if (c.isInsufficientMaterial()) return 'material';
  const k = posKey(node.fen); let n = 0;
  for (let j = 0; j <= i; j++) if (posKey(pz.line[j].fen) === k) n++;
  if (n >= 3) return 'repetition';
  if (c.isDrawByFiftyMoves()) return 'fifty';
  return null;
}
const DRAW_WHY = { stalemate: 'Stalemate', material: 'Neither side has enough pieces left to checkmate', repetition: 'The same position came up three times', fifty: 'Fifty moves without a capture or pawn move' };
const drawText = (end) => `<b>Draw.</b> ${DRAW_WHY[end] || 'The game is over'}.`;
function showAt(i, { sound = false, live = false } = {}) {
  const p = pz.list[pz.idx]; if (!p) return;
  pz.view = Math.max(0, Math.min(i, pz.line.length - 1));
  const node = pz.line[pz.view];
  pz.chess = new Chess(node.fen);
  const movable = canMoveAt(pz.view);
  state.cg.set({
    fen: node.fen, lastMove: node.lm || undefined, check: pz.chess.inCheck(),
    turnColor: pz.chess.turn() === 'w' ? 'white' : 'black',
    // 'both': any piece can be picked up; only the side to move has legal squares, so the others slide back
    movable: { color: movable ? 'both' : undefined, dests: movable ? dests(pz.chess) : new Map() },
    highlight: { custom: new Map() },
  });
  pz.marks = new Map(); pz.baseCustom = new Map(); clearAnnotations();
  if (pz.mode === 'review' && pz.view === pz.base && p.best) {
    // at the puzzle position: best move in green, what you played in the game in red
    const shapes = [{ orig: p.best.slice(0, 2), dest: p.best.slice(2, 4), brush: 'green' }];
    if (p.playedUci && p.playedUci.slice(0, 4) !== p.best.slice(0, 4)) shapes.push({ orig: p.playedUci.slice(0, 2), dest: p.playedUci.slice(2, 4), brush: 'red' });
    setAuto(shapes);
  } else if (pz.mode === 'review' && pz.view === pz.base + 1 && p.playedUci && pz.line[pz.base + 1] && pz.line[pz.base + 1].uci && pz.line[pz.base + 1].uci.slice(0, 4) !== p.playedUci.slice(0, 4)) {
    // right after the solution: the red arrow is the move you played in the game;
    // if you found a different good move, the green arrow is the top choice (the book move when there is one)
    const shapes = [{ orig: p.playedUci.slice(0, 2), dest: p.playedUci.slice(2, 4), brush: 'red' }];
    const top = pz.altTop;
    if (top && top.slice(0, 4) !== pz.line[pz.base + 1].uci.slice(0, 4)) shapes.push({ orig: top.slice(0, 2), dest: top.slice(2, 4), brush: 'green' });
    setAuto(shapes);
  } else if (pz.view !== pz.base || pz.mode === 'review') setAuto([]);
  if (sound && node.san) soundForMove({ san: node.san, captured: node.captured });
  clearMateFx();
  if (pz.chess.isCheckmate()) mateFx(live || sound);
  paintMoveBadge();
  renderMoves();
  scheduleEval();
  if (p.analysis) { anFeedback(); anSave(); }
}

/* ---------- why the solution beats the game move (worked out from the engine's lines) ---------- */
const PVAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PNAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
function materialFor(fen, color) {
  let mine = 0, theirs = 0;
  for (const row of new Chess(fen).board()) for (const x of row) if (x) { if (x.color === color) mine += PVAL[x.type]; else theirs += PVAL[x.type]; }
  return mine - theirs;
}
function matWord(n) {
  n = Math.abs(n);
  return n >= 9 ? 'about a queen' : n >= 5 ? 'about a rook' : n >= 3 ? 'about a piece' : n === 2 ? 'two pawns' : 'a pawn';
}
// Play a line from fen; returns { sans, end (fen), mate (who got mated: 'w'|'b'|null), plies }
function runLine(fen, ucis, max = 8) {
  const c = new Chess(fen), sans = [];
  for (const u of ucis.slice(0, max)) { let mv = null; try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { /* stop */ } if (!mv) break; sans.push(mv); if (c.isGameOver()) break; }
  return { sans, end: c.fen(), mate: c.isCheckmate() ? c.turn() : null };
}
function lineText(fen, moves) {
  const c = new Chess(fen); let n = c.moveNumber(), w = c.turn() === 'w', out = '';
  moves.forEach((m, i) => { if (w) out += `${n}. `; else if (i === 0) out += `${n}… `; out += m.san + ' '; if (!w) n++; w = !w; });
  return out.trim();
}
function firstMoveNote(m) {
  if (m.san.includes('#')) return 'is checkmate';
  const bits = [];
  if (m.captured) bits.push(`captures the ${PNAME[m.captured]} on ${m.to}`);
  if (m.promotion) bits.push(`promotes to a ${PNAME[m.promotion]}`);
  if (m.san.includes('+')) bits.push('comes with check');
  return bits.join(' and ');
}

// Tell the story of a line: a sacrifice, the move that pays it off (fork, discovered attack, recapture), and what's left at the end
function lineStory(p, bestLine, me, oppName) {
  const mv = bestLine.sans; if (mv.length < 3) return null;
  const opp = me === 'w' ? 'b' : 'w';
  const c = new Chess(p.fen);
  let net = 0, sac = null, payoff = null, kingMoved = false;
  for (let i = 0; i < mv.length; i++) {
    const m = mv[i], before = c.fen(); c.move(m.san);
    if (m.captured) net += (m.color === me ? 1 : -1) * M.VAL[m.captured];
    if (m.color === opp && m.piece === 'k' && !m.san.startsWith('O-O')) kingMoved = true;
    if (i === 1 && net <= -2) sac = { type: mv[0].piece, by: m };
    if (i >= 2 && m.color === me && !payoff) {
      const fork = M.forkTargets(c.fen(), m.to, me).filter((t) => t.type !== 'p');
      const disc = M.discovered(before, c.fen(), m.from, m.to, me);
      if (fork.length >= 2) payoff = { m, text: `<b>${esc(m.san)}</b> is a fork: it ${m.san.includes('+') ? 'checks the king and ' : ''}attacks ${fork.filter((t) => t.type !== 'k').map((t) => `the ${M.pieceAt(t)}`).join(' and ') || 'two pieces'} at the same time` };
      else if (disc.length) payoff = { m, text: `<b>${esc(m.san)}</b> uncovers an attack on ${disc[0].target.type === 'k' ? 'the king' : `the ${M.pieceAt(disc[0].target)}`}` };
      else if (sac && m.captured && net > -2) payoff = { m, text: `<b>${esc(m.san)}</b> wins the material back` };
    }
  }
  if (!sac && !payoff) return null;
  const B = `<b>${esc(mv[0].san)}</b>`;
  const end = net >= 1 ? `you come out ${net >= 3 ? 'a piece' : net === 2 ? 'two pawns' : 'a pawn'} up` : net >= 0 ? 'material is level again' : '';
  let t;
  if (sac && payoff) t = `${B} is a ${M.NAME[sac.type]} sacrifice to ${kingMoved || mv[1].piece === 'k' ? `drag ${oppName}'s king forward` : 'break open the position'}. The point comes a few moves later: ${payoff.text}${end ? `, and ${end}` : ''}.`;
  else if (sac) t = `${B} gives up the ${M.NAME[sac.type]} for an attack: ${oppName}'s position falls apart${end ? ` and ${end}` : ''}.`;
  else t = `${B} sets something up: a few moves later, ${payoff.text}${end ? `, and ${end}` : ''}.`;
  if (kingMoved) t += ` ${oppName}'s king has also lost the right to castle.`;
  return t;
}
async function explainHtml(p) {
  const me = p.color, opp = me === 'w' ? 'b' : 'w', oppName = me === 'w' ? 'Black' : 'White';
  try { await verifyPuzzle(p); } catch (e) { /* use what we have */ }
  const bestUci = pz.solvedUci || p.best, bestSan = pz.solvedSan || p.bestSan;
  let list = null, played = null;
  try { list = await topMoves(p.fen); } catch (e) { /* engine busy */ }
  try { played = await playedEval(p); } catch (e) { /* engine busy */ }
  const ver = p.verified;
  const bestScore = (ver && ver.list && ver.list.find((x) => x.move === bestUci)) || (list && (list.find((x) => x.move === bestUci) || list[0]));
  const pct = (e) => (e ? Math.round(povOf(p, e)) : null);
  const bestLine = runLine(p.fen, bestScore && bestScore.move === bestUci && bestScore.pv ? bestScore.pv : (p.pv && p.pv[0] === bestUci ? p.pv : [bestUci]));
  // what the opponent does after your game move: the saved reply, or else the engine's answer
  const gpv = p.replyPv && p.replyPv.length ? p.replyPv : (played && played.pv ? (played.pv[0] === p.playedUci ? played.pv.slice(1) : played.pv) : []);
  const gameLine = runLine(p.fen, [p.playedUci, ...gpv]);
  const line = (l) => esc(lineText(p.fen, l.sans));
  const out = [];
  const opening = new Chess(p.fen).moveNumber() <= 12;
  const king = (t) => (t.type === 'k' ? `${oppName}'s king` : `the ${M.pieceAt(t)}`);
  const yourK = (t) => (t.type === 'k' ? 'your king' : `your ${M.pieceAt(t)}`);
  const and = (arr) => (arr.length > 1 ? arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1] : arr[0] || '');

  const a0 = pct(bestScore), b0 = pct(played);
  /* ---------- 1. the idea behind the solution ---------- */
  const first = bestLine.sans[0];
  let why = '', showLine = true;
  if (first) {
    const B = `<b>${esc(first.san)}</b>`;
    const before = new Chess(p.fen), after = new Chess(p.fen); after.move(first.san);
    const cap = M.captures(bestLine.sans, me);
    const gain = cap.won.length ? `you win ${M.listPieces(cap.won)}${cap.lost.length ? ` for ${M.listPieces(cap.lost)}` : ''}` : '';
    const threatsBefore = M.threatened(p.fen, me);
    const fork = first.san.includes('#') ? [] : M.forkTargets(after.fen(), first.to, me).filter((t) => t.type !== 'p');
    const disc = M.discovered(p.fen, after.fen(), first.from, first.to, me);
    const ps = M.pinsAndSkewers(after.fen(), first.to, me);
    const mt = M.mateThreat(p.fen, me);
    const mtStill = mt && (() => { const t = M.mateThreat(after.fen(), me); return t && t.to === mt.to && t.piece === mt.piece; })();
    const nt = M.newThreats(p.fen, after.fen(), me);
    const trap = M.attacks(after.fen(), first.to, me).find((t) => M.trapped(after.fen(), t.sq));
    const story = lineStory(p, bestLine, me, oppName);
    const promo = bestLine.sans.find((m) => m.color === me && m.promotion);
    const guardedBefore = first.captured ? M.guarding(before, first.to) : [];
    const removed = guardedBefore.find((g) => bestLine.sans.some((m, i) => i > 0 && m.color === me && m.to === g.sq && m.captured));
    const backed = (t) => (t.backers.length ? `, with the ${M.NAME[t.piece]} backed up by the ${M.pieceAt(t.backers[0])}` : '');
    const payoffText = gain ? ` In the end ${gain}.` : '';

    if (mt && !mtStill && bestLine.mate !== opp) {
      why = `${B} stops a checkmate. ${oppName} was threatening <b>${esc(mt.san)}</b>${backed(mt)}${mt.backers.length ? ', so your king couldn\'t take it' : ''}.${first.captured ? ` And it takes the ${M.NAME[first.captured]} while it's at it.` : ''}`;
    } else if (bestLine.mate === opp) {
      const n = Math.ceil(bestLine.sans.length / 2);
      why = n <= 1 ? `${B} is checkmate.` : `${B} starts a forced checkmate in ${n}. Every ${oppName} reply loses.`;
    } else if (first.captured && !before.attackers(first.to, opp).length) {
      why = `${B} simply takes the undefended ${M.NAME[first.captured]} on ${first.to}.${cap.net > M.VAL[first.captured] ? payoffText : ''}`;
    } else if (removed) {
      why = `${B} removes a defender: the ${M.NAME[first.captured]} on ${first.to} was guarding the ${M.pieceAt(removed)}, and once it's gone you can take that too.${payoffText}`;
    } else if (first.captured && M.VAL[first.captured] >= 3 && cap.net >= M.VAL[first.captured] - 1) {
      why = `${B} wins the ${M.NAME[first.captured]} on ${first.to}, and ${oppName} can't win the material back.`;
    } else if (first.captured && M.VAL[first.captured] >= 5 && cap.net >= 3) {
      why = `${B} wins the ${M.NAME[first.captured]} on ${first.to}. ${oppName} gets a little back, but ${gain}.`;
    } else if (fork.length >= 2) {
      why = `${B} is a fork: your ${M.NAME[first.piece]} attacks ${and(fork.map(king))} at once, and ${oppName} can't save everything.${payoffText}`;
    } else if (ps.length && ps[0].kind === 'pin' && cap.net >= 0) {
      const x = ps[0];
      why = `${B} pins the ${M.pieceAt(x.front)}: ${x.absolute ? 'it can\'t move at all, because the king is behind it' : `if it moves, the ${M.pieceAt(x.back)} behind it is lost`}.${payoffText}`;
    } else if (ps.length && ps[0].kind === 'skewer' && cap.net >= 1) {
      const x = ps[0];
      why = `${B} is a skewer: it attacks ${king(x.front)}, and when ${x.front.type === 'k' ? 'the king' : 'it'} moves out of the way, the ${M.pieceAt(x.back)} behind is lost.${payoffText}`;
    } else if (disc.length) {
      const d = disc[0];
      why = `${B} is a discovered ${d.target.type === 'k' ? 'check' : 'attack'}: moving it opens the line for your ${M.NAME[d.by.type]} on ${d.by.sq} to hit ${king(d.target)}.${payoffText}`;
    } else if (trap && cap.net >= 1) {
      why = `${B} traps the ${M.pieceAt(trap)}: it's under attack and every square it can run to loses it too.${payoffText}`;
    } else if (threatsBefore.some((t) => t.sq === first.from) && cap.net >= 0) {
      const t = threatsBefore.find((x) => x.sq === first.from);
      const hits = M.attacks(after.fen(), first.to, me).slice(0, 2);
      why = `Your ${M.pieceAt(t)} was under attack. ${B} gets it to safety${first.san.includes('+') ? ' with check' : hits.length ? `, and from ${first.to} it attacks ${and(hits.map((h) => `the ${M.pieceAt(h)}`))}` : ''}.${payoffText}`;
    } else if (story) {
      why = story;
    } else if (nt.mate) {
      why = `${B} threatens checkmate with <b>${esc(nt.mate.san)}</b>, and ${oppName} has to spend the next move stopping it.${payoffText}`;
    } else if (promo) {
      why = `${B} gets your pawn rolling: in this line it reaches the last rank and becomes a ${M.NAME[promo.promotion]}.`;
    } else if (nt.pieces.length && cap.net >= 1) {
      why = `${B} attacks ${and(nt.pieces.slice(0, 2).map((t) => `the ${M.pieceAt(t)}`))}, and ${oppName} can't cover everything.${payoffText}`;
    } else if (cap.net >= 1) {
      why = `${B}${first.san.includes('+') ? ', with check,' : ''} wins material.${payoffText}`;
    } else if (cap.net <= -2 && povOf(p, bestScore || {}) >= 60) {
      why = `${B} gives up ${M.listPieces(cap.lost)} on purpose, and the attack is worth more than the material.`;
    } else {
      // quiet moves: say what they do
      const home = first.color === 'w' ? '1' : '8';
      const hits = M.attacks(after.fen(), first.to, me).slice(0, 2);
      const passed = first.piece === 'p' && M.isPassed(after, first.to);
      const endgame = (() => { let n = 0; for (const row of before.board()) for (const x of row) if (x && 'qrbn'.includes(x.type)) n++; return n <= 4; })();
      const kc = (sq) => { const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1; return Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); };
      let what;
      if (first.san.startsWith('O-O')) what = 'castles, getting your king to safety and your rook into the game';
      else if (first.san.includes('+')) what = 'gives check and keeps the initiative';
      else if (endgame && first.piece === 'k' && kc(first.to) < kc(first.from)) what = 'brings your king toward the center. In an endgame the king is a fighting piece';
      else if (passed) what = `pushes your passed pawn. Nothing can stop it with a pawn, so ${oppName} has to tie a piece down to it`;
      else if ('nb'.includes(first.piece) && first.from[1] === home) what = `develops your ${M.NAME[first.piece]}${hits.length ? ` with an attack on the ${M.pieceAt(hits[0])}` : ''}`;
      else if (first.piece === 'p' && ['c3', 'c6'].includes(first.to) && opening) what = `prepares to push the ${me === 'w' ? 'd-pawn to d4' : 'd-pawn to d5'} with pawn support`;
      else if (first.piece === 'p' && 'cdef'.includes(first.to[0]) && opening) what = 'claims space in the center';
      else if (nt.pieces.length) what = `creates a threat against the ${M.pieceAt(nt.pieces[0])}`;
      else if (first.piece === 'r' && (() => { const f = first.to[0]; let mine = 0, theirs = 0; for (let r = 1; r <= 8; r++) { const x = after.get(f + r); if (x && x.type === 'p') (x.color === me ? mine++ : theirs++); } return mine === 0; })()) what = `puts your rook on the ${first.to[0]}-file, where nothing blocks it`;
      else if (hits.length) what = `puts pressure on the ${and(hits.map((t) => M.pieceAt(t)))}`;
      else {
        const mob = (fen, sq) => { const c = new Chess(fen); if (c.turn() !== me) { const f = fen.split(' '); f[1] = me; f[3] = '-'; try { return new Chess(f.join(' ')).moves({ square: sq }).length; } catch (e) { return 0; } } return c.moves({ square: sq }).length; };
        const m0 = mob(p.fen, first.from), m1 = mob(after.fen(), first.to);
        what = m1 >= m0 + 3 ? `makes your ${M.NAME[first.piece]} more active: it goes from ${m0} squares to ${m1}` : 'is a calm, safe move';
      }
      const drop = a0 !== null && b0 !== null ? a0 - b0 : 0;
      why = drop >= 20 ? `There's no trick to find here. The point is to avoid <b>${esc(p.played)}</b>. ${B} ${what}.` : `${B} ${what}.`;
    }
    // both moves use the same piece: say what the better square does that the other one doesn't
    const g0m = gameLine.sans[0];
    if (g0m && g0m.from === first.from && g0m.san !== first.san && bestLine.mate !== opp && !(mt && !mtStill)) {
      const hits = M.attacks(after.fen(), first.to, me).slice(0, 2);
      const extra = first.san.includes('+') ? ' with check' : hits.length ? `, where it attacks ${and(hits.map((t) => `the ${M.pieceAt(t)}`))}` : '';
      const gAfter = new Chess(p.fen); gAfter.move(g0m.san);
      why = M.enPrise(gAfter, g0m.to, me)
        ? `Both <b>${esc(first.san)}</b> and <b>${esc(g0m.san)}</b> move your ${M.NAME[first.piece]}, but on ${g0m.to} it can be taken. ${first.to} is safe${extra}.${payoffText}`
        : `Both <b>${esc(first.san)}</b> and <b>${esc(g0m.san)}</b> move your ${M.NAME[first.piece]}${threatsBefore.some((t) => t.sq === first.from) ? ' out of danger' : ''}, but <b>${esc(first.san)}</b> puts it on the better square${extra}.${payoffText}`;
    }
    if (ver && ver.gap >= 12 && bestLine.mate !== opp) why += ' It\'s the only move that keeps your advantage here.';
    if (showLine && bestLine.sans.length > 1) why += `<br><span class="small muted">Best line: ${line(bestLine)}</span>`;
  }
  if (why) out.push(why);

  /* ---------- 2. what went wrong in the game ---------- */
  const g0 = gameLine.sans[0];
  if (g0) {
    const who = p.drill ? 'In your games' : 'In the game';
    const G = `<b>${esc(g0.san)}</b>`, reply = gameLine.sans[1];
    const afterG = new Chess(p.fen); afterG.move(g0.san);
    const afterR = reply ? (() => { const a = new Chess(afterG.fen()); a.move(reply.san); return a; })() : null;
    const R = reply ? `<b>${esc(reply.san)}</b>` : '';
    const cap = M.captures(gameLine.sans, me);
    const threatsBefore = M.threatened(p.fen, me);
    const replyFork = reply && afterR && !reply.san.includes('#') ? M.forkTargets(afterR.fen(), reply.to, opp) : [];
    const replyPS = reply && afterR ? M.pinsAndSkewers(afterR.fen(), reply.to, opp).filter((x) => x.kind === 'pin' && x.front.type !== 'p') : [];
    const replyMate = afterR && !reply.san.includes('+') ? M.mateThreat(afterR.fen(), me) : null;
    const bf = bestLine.sans[0];
    const missed = bf && bf.captured && M.VAL[bf.captured] >= 3 && g0.to !== bf.to && M.captures(bestLine.sans, me).net >= 2 ? `${G} misses that you could take the ${M.NAME[bf.captured]} on ${bf.to}.` : '';
    const mtG = M.mateThreat(afterG.fen(), me);
    const before = new Chess(p.fen);
    const notCastled = (() => { const k = before.get(me === 'w' ? 'e1' : 'e8'); return k && k.type === 'k'; })();
    const undev = M.undeveloped(before, me);
    const chased = reply && afterR && opening && g0.piece === 'q' && afterR.attackers(g0.to, opp).length && 'pnb'.includes(reply.piece);
    let bad;
    if (gameLine.mate === me && mtG && reply && reply.san === mtG.san) bad = `${G} doesn't deal with the threat, and ${R} is checkmate${mtG.backers.length ? ` (the ${M.NAME[mtG.piece]} is backed up by the ${M.pieceAt(mtG.backers[0])})` : ''}.`;
    else if (gameLine.mate === me) bad = `${G} walks into a forced checkmate.`;
    else if (reply && reply.captured && reply.to === g0.to && M.enPrise(afterG, g0.to, me)) bad = `${G} puts your ${M.NAME[g0.piece]} on a square where it can simply be taken by ${R}.`;
    else if (reply && reply.captured && threatsBefore.some((t) => t.sq === reply.to)) bad = `${oppName} was already attacking your ${M.pieceAt(threatsBefore.find((t) => t.sq === reply.to))}, and ${G} doesn't deal with it. ${R} takes it.`;
    else if (reply && reply.captured && M.enPrise(afterG, reply.to, me)) bad = `${G} leaves your ${M.NAME[reply.captured]} on ${reply.to} without protection, and ${R} takes it.`;
    else if (replyFork.length >= 2) bad = `${G} allows ${R}, a fork of ${and(replyFork.map(yourK))}.`;
    else if (replyMate) bad = `After ${G}, ${oppName} plays ${R} and threatens <b>${esc(replyMate.san)}</b>, checkmate.`;
    else if (replyPS.length) bad = `After ${G}, ${R} pins ${yourK(replyPS[0].front)}${replyPS[0].absolute ? ' to your king' : ` to your ${M.NAME[replyPS[0].back.type]}`}.`;
    else if (chased) bad = `${G} brings your queen out early, and ${oppName} develops with tempo: ${R} attacks her and she has to move again.`;
    else if (opening && g0.piece === 'k' && notCastled && !g0.san.startsWith('O-O')) bad = `${G} moves your king and gives up the right to castle, so it stays stuck in the middle.`;
    else if (cap.net <= -1) bad = `${G} lets ${oppName} win ${M.listPieces(cap.lost)}.`;
    else if (reply && afterR && M.enPrise(afterR, g0.to, me)) bad = `After ${G}, ${R} attacks your ${M.NAME[g0.piece]} on ${g0.to} again.`;
    else if (opening && undev >= 2 && 'aghb'.includes(g0.to[0]) && g0.piece === 'p') bad = `${G} spends a move on the edge of the board while ${undev} of your pieces are still at home.`;
    else if (reply && reply.san.includes('+')) bad = `${G} lets ${oppName} start checking with ${R} and take over.`;
    else if (reply) { const rh = afterR ? M.attacks(afterR.fen(), reply.to, opp).slice(0, 2) : []; bad = `${G} lets ${oppName} answer ${R}${rh.length ? `, hitting ${and(rh.map(yourK))}` : ''}, and your advantage slips away.`; }
    else bad = `${G} misses the chance.`;
    if (missed) bad = /checkmate/.test(bad) ? `${missed} Worse, it walks into a checkmate.` : missed;
    bad = `${who}, ${bad[0] === '<' ? bad : bad[0].toLowerCase() + bad.slice(1)}`.replace(`${who}, ${oppName.toLowerCase()}`, `${who}, ${oppName}`);
    if (gameLine.sans.length > 1) bad += `<br><span class="small muted">What happens: ${line(gameLine)}</span>`;
    out.push(bad);
  }

  /* ---------- 3. the numbers and a tip ---------- */
  const a = pct(bestScore), b = pct(played);
  if (a !== null && b !== null) out.push(`<span class="small muted">Your winning chances: <b>${a}%</b> after ${esc(bestSan)} vs <b>${b}%</b> after ${esc(p.played)}.</span>`);
  const tip = TAGS[p.primary] && TAGS[p.primary].tip;
  if (tip) out.push(`<span class="small muted">Tip: ${esc(tip)}</span>`);
  return out.map((x) => `<p>${x}</p>`).join('');
}

/* ---------- deeper check of each puzzle's answer ---------- */
// The puzzle's answer comes from a quick scan of the whole game. When a puzzle comes up, the engine looks again,
// longer and at the top few moves, and corrects the answer if it finds something better. Results are kept on this device.
function verStore() { if (!verCache) { try { verCache = JSON.parse(localStorage.getItem(VER_KEY) || '{}'); } catch (e) { verCache = {}; } } return verCache; }
function verSave() { try { const k = Object.keys(verCache); if (k.length > 4000) k.slice(0, k.length - 4000).forEach((x) => delete verCache[x]); localStorage.setItem(VER_KEY, JSON.stringify(verCache)); } catch (e) { /* storage full */ } }
function applyVerified(p, v) {
  if (v.b && v.b !== p.best) {
    p.best = v.b; p.bestSan = v.bs; p.pv = v.pv;
    p.mateIn = v.m || undefined;
  }
  p.verified = { gap: v.g, ok: v.ok, list: v.list || null, l: v.l || null };
}
// Moves that solve the puzzle: within 4% winning chances of the best one (from the deeper check)
const GOOD_GAP = 4, BETTER_GAP = 1.5;
function goodMoves(p) {
  const l = p.verified && p.verified.l; if (!l || !l.length) return null;
  return l.filter((x) => l[0][2] - x[2] <= GOOD_GAP);
}
function verifyPuzzle(p) {
  if (!p || p.endgame || !p.best) return Promise.resolve();
  if (p._verify) return p._verify;
  const key = prog.puzzleKey(p), saved = verStore()[key];
  if (saved) applyVerified(p, saved); // keeps the answer you saw before stable
  if (saved && saved.l) return (p._verify = Promise.resolve());
  // older checks only kept the single best move: look again so every good answer is known
  p._verify = pzRun((e) => e.analyseMulti(p.fen, 2000, 5)).then((list) => {
    if (!list || !list.length) return;
    const top = list[0], w0 = povOf(p, top);
    const mine = list.find((x) => x.move === p.best);
    // keep the original answer unless the deeper look finds something clearly better
    const keep = mine && w0 - povOf(p, mine) <= 2;
    const best = keep ? mine : top;
    const second = list.find((x) => x.move !== best.move);
    const gap = second ? Math.round(povOf(p, best) - povOf(p, second)) : 50;
    const playedHit = list.find((x) => x.move === p.playedUci);
    const ok = !(playedHit && povOf(p, best) - povOf(p, playedHit) < 4); // the game move turned out fine: not a real mistake
    let bs = p.bestSan;
    try { bs = new Chess(p.fen).move({ from: best.move.slice(0, 2), to: best.move.slice(2, 4), promotion: best.move[4] || 'q' }).san; } catch (e) { /* keep */ }
    const sanOf = (u) => { try { return new Chess(p.fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }).san; } catch (e) { return u; } };
    // every move the engine looked at, with its winning chances for you: [uci, san, win%, line]
    const l = list.map((x) => [x.move, sanOf(x.move), Math.round(povOf(p, x) * 10) / 10, (x.pv || [x.move]).slice(0, 10)]).sort((a, b) => b[2] - a[2]);
    const v = { b: best.move, bs, pv: (best.pv || [best.move]).slice(0, 10), g: gap, ok, l, m: best.mate !== undefined && ((p.color === 'w') === (best.mate > 0)) ? Math.abs(best.mate) : 0 };
    verStore()[key] = v; verSave();
    applyVerified(p, { ...v, list });
  }).catch(() => {});
  return p._verify;
}

function explainFade() {
  const b = $('pzExplain'); if (!b) return;
  b.classList.toggle('more', b.scrollHeight - b.scrollTop - b.clientHeight > 4);
}
function showExplain(p) {
  const box = $('pzExplain'); if (!box || !p) return;
  const key = pkey(p);
  box.dataset.k = key;
  box.classList.remove('hidden');
  if (p.ext) { // a practice puzzle: the idea and the line
    const w = EXT.themeWords(p.themes), line = uciLineSan(p.fen, p.pv || []);
    box.innerHTML = `<h4>Why ${esc(pz.solvedSan || p.bestSan)} works</h4>${w.length ? `<p class="small">The idea: <b>${esc(w.join(', '))}</b>.</p>` : ''}<p class="small">The line: <b>${esc(lineFrom({ ...p, pvSan: line }))}</b></p><p class="small muted">A practice puzzle from the Lichess puzzle database, rated ${p.rating}.</p>`;
    explainFade(); return;
  }
  box.innerHTML = `<h4>Why ${esc(pz.solvedSan || p.bestSan)} beats ${esc(p.played)}</h4><p class="small muted">Working it out…</p>`;
  explainHtml(p).then((html) => { if (box.dataset.k === key) { box.innerHTML = `<h4>Why ${esc(pz.solvedSan || p.bestSan)} beats ${esc(p.played)}</h4>${html}`; explainFade(); } })
    .catch(() => { if (box.dataset.k === key) box.classList.add('hidden'); });
}

$('pzExplain').addEventListener('scroll', explainFade, { passive: true });
window.addEventListener('resize', () => setTimeout(explainFade, 150));

/* ---------- what you actually played in the game ---------- */
async function playedEval(p) {
  if (p._played) return p._played;
  const list = await topMoves(p.fen);
  const hit = list && list.find((m) => m.move === p.playedUci);
  if (hit) return (p._played = hit);
  const c = new Chess(p.fen);
  try { c.move({ from: p.playedUci.slice(0, 2), to: p.playedUci.slice(2, 4), promotion: p.playedUci[4] || 'q' }); } catch (e) { return null; }
  if (c.isGameOver()) return null;
  const r = await pzRun((e) => e.analyse(c.fen(), 350));
  return (p._played = r);
}
function addGameRow(box, seq) {
  const p = pz.list[pz.idx];
  if (!p || !p.playedUci || !p.gameNext || !p.gameNext.length) return;
  const sans = uciLineSan(p.fen, p.gameNext.slice(0, 10));
  if (!sans.length) return;
  const c = new Chess(p.fen);
  let n = c.moveNumber(), w = c.turn() === 'w', txt = '';
  sans.forEach((san, i) => { if (w) txt += `${n}. `; else if (i === 0) txt += `${n}… `; txt += (i === 0 ? `<b>${esc(san)}</b>` : esc(san)) + ' '; if (!w) n++; w = !w; });
  const row = document.createElement('button');
  row.type = 'button'; row.className = 'pzline game'; row.title = 'Play through what happened in your game';
  row.innerHTML = `<span class="ev" id="pzGameEv">…</span><span class="mv"><span class="tag">Your game</span> ${txt.trim()}</span>`;
  box.appendChild(row);
  row.addEventListener('click', () => setCont('game'));
  playedEval(p).then((e) => {
    if (seq !== evalSeq || !e || !document.getElementById('pzGameEv')) return;
    const ev = $('pzGameEv'); ev.textContent = fmtEval(e);
    ev.classList.toggle('b', e.mate !== undefined ? e.mate < 0 : (e.cp || 0) < 0);
  }).catch(() => {});
}

/* ---------- illegal move: the target square flashes red ---------- */
function boardSquareAt(e) {
  const r = $('board').getBoundingClientRect(), pt = e.changedTouches ? e.changedTouches[0] : e;
  const x = Math.floor((pt.clientX - r.left) / r.width * 8), y = Math.floor((pt.clientY - r.top) / r.height * 8);
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  const white = state.cg.state.orientation !== 'black';
  return 'abcdefgh'[white ? x : 7 - x] + (white ? 8 - y : y + 1);
}
function flashSquare(sq) {
  haptic('light');
  const white = state.cg.state.orientation !== 'black';
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
  const el = document.createElement('div');
  el.className = 'sq-flash';
  el.style.left = ((white ? f : 7 - f) * 12.5) + '%'; el.style.top = ((white ? 7 - r : r) * 12.5) + '%';
  $('board').closest('.board-wrap').appendChild(el);
  setTimeout(() => el.remove(), 600);
}
let pressInfo = null;
function legalFrom(orig) { const d = state.cg && state.cg.state.movable.dests; return (d && d.get(orig)) || []; }
function onBoardPress(e) {
  if (!state.cg || (e.button !== undefined && e.button !== 0) || !state.cg.state.movable.color) { pressInfo = null; return; }
  const sq = boardSquareAt(e); if (!sq) { pressInfo = null; return; }
  const sel = state.cg.state.selected, here = state.cg.state.pieces.get(sq), selPiece = sel && state.cg.state.pieces.get(sel);
  // click-to-move: a piece is picked up and you click a square it can't go to (not another of its own pieces)
  if (sel && sel !== sq && !legalFrom(sel).includes(sq) && !(here && selPiece && here.color === selPiece.color)) flashSquare(sq);
  else if (sel && sel !== sq && legalFrom(sel).includes(sq)) haptic('tap'); // click-to-move onto a legal square
  pressInfo = here ? { orig: sq, fen: pz.line && pz.line[pz.view] ? pz.line[pz.view].fen : '', legal: legalFrom(sq) } : null;
}
function onBoardRelease(e) {
  const p = pressInfo; pressInfo = null;
  if (!p || !state.cg) return;
  const sq = boardSquareAt(e);
  // the move already went through (the board has moved on): nothing to flag
  const moved = pz.line && pz.line[pz.view] && pz.line[pz.view].fen !== p.fen;
  // dragged a piece onto a square it can't legally reach (judged by the moves legal when it was picked up)
  if (sq && sq !== p.orig && !moved && !p.legal.includes(sq)) flashSquare(sq);
  else if (sq && sq !== p.orig && (moved || p.legal.includes(sq))) haptic('tap'); // dropped on a legal square
}

/* ---------- right-click marks (whole squares, colors from the board settings) ---------- */
function paintMarks() {
  if (!state.cg) return;
  const custom = new Map(pz.baseCustom || []);
  for (const [sq, cls] of pz.marks || []) custom.set(sq, cls);
  state.cg.set({ highlight: { custom } });
}
const setAuto = (shapes) => { if (state.annot) state.annot.setAuto(shapes); };
function clearAnnotations() { if (state.annot) { state.annot.arrows = []; state.annot.marks = new Map(); state.annot.render(); } }


/* ---------- opening book (named openings) ---------- */
const moveLabel = (i) => { const n = pz.line[i]; if (!n || !n.san) return ''; const no = new Chess(pz.line[i - 1].fen).moveNumber(); return `${no}${n.color === 'w' ? '.' : '…'} ${n.san}`; };
const MINI = {
  book: '<span class="mini-badge book" title="Book move"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.6c2.3-.8 4.6-.6 6 .7v9.1c-1.4-1.2-3.7-1.4-6-.7zM14.5 3.6c-2.3-.8-4.6-.6-6 .7v9.1c1.4-1.2 3.7-1.4 6-.7z" fill="#fff"/></svg></span>',
  engine: '<span class="mini-badge engine" title="Engine move"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.6 1 3.5 9.2h4L6.4 15l6.1-8.2h-4z" fill="#fff"/></svg></span>',
};
function bookHtml() {
  const info = pz.line ? bookInfo(pz.line.map((n) => n.fen), pz.view) : null;
  if (!info) return '';
  const name = info.opening ? info.opening.name : 'Starting position';
  const full = info.opening ? `${info.opening.eco} ${info.opening.name}` : name;
  let inner;
  if (info.inBook && info.moves.length) inner = `${info.moves.slice(0, 6).map((m) => `<button type="button" class="bkmv" data-san="${esc(m)}" title="Play ${esc(m)}">${esc(m)}</button>`).join('')}<span class="bkname">${esc(name)}</span>`;
  else if (info.inBook) inner = `<span class="bkname">${esc(name)} · end of the book line</span>`;
  else inner = `<span class="bkname">${esc(name)} · left book at <b>${esc(moveLabel(info.lastIn + 1))}</b></span>`;
  return `<div class="pzline book" title="${esc(full)}"><span class="tag bk">${MINI.book}Book</span><span class="mv">${inner}</span></div>`;
}
function wireBook(box) {
  box.querySelectorAll('.bkmv').forEach((b) => b.addEventListener('click', () => playSanAt(b.dataset.san)));
}
onBookReady(() => { if (!pz.line) return; renderMoves(); if (pz.mode === 'review') scheduleEval(); });


/* ---------- engine / opening explorer switch in the analysis panel ---------- */
let linesView = (() => { try { return localStorage.getItem('wsc-lines-view') === 'explorer' ? 'explorer' : 'engine'; } catch (e) { return 'engine'; } })();
const explorerFits = (fen) => { try { return new Chess(fen).moveNumber() <= 25; } catch (e) { return false; } };
function linesHead(fen, right) {
  if (!explorerFits(fen)) return `<div class="pzlines-head"><span>Best moves here</span><span>${right}</span></div>`;
  const b = (v, l) => `<button type="button" data-lv="${v}" class="${linesView === v ? 'on' : ''}">${l}</button>`;
  return `<div class="pzlines-head"><span class="lv">${b('engine', 'Engine')}${b('explorer', 'Explorer')}</span><span>${right}</span></div>`;
}
function wireHead(box) {
  box.querySelectorAll('[data-lv]').forEach((b) => b.addEventListener('click', () => {
    linesView = b.dataset.lv; try { localStorage.setItem('wsc-lines-view', linesView); } catch (e) { /* ignore */ }
    updateEval();
  }));
}
const fmtGames = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n);
function wdlBar(m) {
  const t = m.white + m.draws + m.black || 1, pc = (x) => Math.round(x / t * 100);
  const w = pc(m.white), d = pc(m.draws), bl = Math.max(0, 100 - w - d);
  return `<span class="wdl" title="White wins ${w}% · draws ${d}% · Black wins ${bl}%"><i class="w" style="width:${w}%">${w >= 18 ? w + '%' : ''}</i><i class="d" style="width:${d}%">${d >= 18 ? d + '%' : ''}</i><i class="b" style="width:${bl}%">${bl >= 18 ? bl + '%' : ''}</i></span>`;
}
async function renderExplorer(lines, fen, seq) {
  const src = explorerSource();
  const srcSeg = `<span class="exsrc"><button type="button" data-src="masters" class="${src === 'masters' ? 'on' : ''}">Masters</button><button type="button" data-src="lichess" class="${src === 'lichess' ? 'on' : ''}">Lichess</button></span>`;
  const head = linesHead(fen, explorerConnected() ? srcSeg : 'Lichess');
  if (!explorerConnected()) {
    lines.innerHTML = head + bookHtml() + `<div class="exconnect"><p>See how often each move is played and how it scores, from millions of games. Lichess asks for a free Lichess account to use its explorer.</p><button type="button" class="btn" id="exConnect">Connect Lichess</button></div>`;
    wireHead(lines); wireBook(lines);
    $('exConnect').addEventListener('click', () => connectLichess());
    return;
  }
  if (!lines.querySelector('.exrows')) { lines.innerHTML = head + bookHtml() + '<div class="exrows"><div class="pzline" style="cursor:default">Loading the explorer…</div></div>'; wireHead(lines); wireBook(lines); }
  let data = null, err = null;
  try { data = await explore(fen, src); } catch (e) { err = e; }
  if (seq !== evalSeq || !pz.line || !pz.line[pz.view] || pz.line[pz.view].fen !== fen || linesView !== 'explorer') return;
  if (err && err.code === 'auth') { renderExplorer(lines, fen, seq); return; }
  let rows;
  if (err) rows = `<div class="pzline" style="cursor:default">The Lichess explorer isn't answering right now. Try again in a bit.</div>`;
  else if (!data.moves.length) rows = `<div class="pzline" style="cursor:default">No ${src === 'masters' ? 'master' : 'Lichess'} games reached this position.</div>`;
  else rows = data.moves.slice(0, 6).map((m) => `<button type="button" class="pzline exmv" data-san="${esc(m.san)}" title="Play ${esc(m.san)}"><span class="exsan">${esc(m.san)}</span><span class="exn">${fmtGames(m.games)}</span>${wdlBar(m)}</button>`).join('');
  lines.innerHTML = head + bookHtml() + `<div class="exrows">${rows}</div><div class="exfoot"><span>${data ? fmtGames(data.total) + ' games' : ''}</span><button type="button" class="linkbtn" id="exOff">Disconnect Lichess</button></div>`;
  wireHead(lines); wireBook(lines);
  lines.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => { setExplorerSource(b.dataset.src); lines.querySelector('.exrows')?.remove(); updateEval(); }));
  lines.querySelectorAll('.exmv').forEach((b) => b.addEventListener('click', () => playSanAt(b.dataset.san)));
  lines.dataset.fen = fen; lines.classList.remove('stale');
  $('exOff').addEventListener('click', () => { disconnectLichess(); updateEval(); });
}
// The analysis panel always describes one position; after the board moves on (arrows, moves), old buttons do nothing
const panelFresh = () => { const l = $('pzLines'); return !!(l && pz.line && pz.line[pz.view] && l.dataset.fen === pz.line[pz.view].fen); };
function playSanAt(san) {
  if (!panelFresh()) return;
  const at = pz.view, c = new Chess(pz.line[at].fen);
  let mv = null; try { mv = c.move(san); } catch (e) { /* not legal */ }
  if (!mv) return;
  enterAnalysis({ reply: false });
  pzToken++;
  appendUcis(at, [mv.from + mv.to + (mv.promotion || '')]);
  showAt(at + 1, { sound: true });
  const p = pz.list[pz.idx]; if (p && p.drill) badgeMove(p, at, mv);
}

/* ---------- eval bar + engine lines (live once the puzzle is done) ---------- */
let evalTimer = null, evalSeq = 0;
function fmtEval(e) {
  if (e.mate !== undefined) return (e.mate > 0 ? '' : '-') + 'M' + Math.abs(e.mate);
  const v = (e.cp || 0) / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(Math.abs(v) >= 10 ? 0 : 1);
}
function setEvalBar(whitePct, label) {
  const bar = $('evalBar'), fill = $('evalFill'), num = $('evalNum');
  const flip = state.cg && state.cg.state.orientation === 'black';
  bar.classList.toggle('flip', flip);
  if (whitePct === null) { bar.classList.add('off'); bar.setAttribute('aria-label', 'Evaluation hidden while solving'); num.textContent = ''; return; }
  bar.classList.remove('off');
  fill.style.setProperty('--evp', Math.max(2, Math.min(98, whitePct)) + '%'); // height on desktop, width on phones
  num.textContent = label;
  // the number sits at the end of the side that's ahead
  const whiteAhead = whitePct >= 50;
  num.className = 'evalbar-num ' + ((whiteAhead !== flip) ? 'bottom' : 'top') + (whiteAhead ? ' onwhite' : ' onblack');
  bar.setAttribute('aria-label', 'Evaluation ' + label);
}
function scheduleEval() {
  clearTimeout(evalTimer);
  const lines = $('pzLines');
  { const n = pz.line && pz.line[pz.view]; if (n && lines.dataset.fen && lines.dataset.fen !== n.fen) lines.classList.add('stale'); }
  const cur = pz.list[pz.idx];
  if (pz.mode !== 'review' || (cur && cur.endgame && !pz.egShow)) { setEvalBar(null); lines.classList.add('hidden'); lines.innerHTML = ''; return; }
  evalTimer = setTimeout(updateEval, 120);
}
async function updateEval() {
  const seq = ++evalSeq, node = pz.line && pz.line[pz.view]; if (!node) return;
  const fen = node.fen, c = new Chess(fen), lines = $('pzLines');
  if (lines.dataset.fen !== fen) { lines.classList.add('stale'); if (!lines.querySelector('.pzline')) lines.innerHTML = ''; }
  const stamp = () => { lines.dataset.fen = fen; lines.classList.remove('stale'); };
  lines.classList.remove('hidden');
  const end = nodeEnd(pz.view);
  if (end) {
    const mated = end === 'checkmate';
    anLiveStop(); if (anOn()) setAuto([]);
    setEvalBar(mated ? (c.turn() === 'w' ? 0 : 100) : 50, mated ? (c.turn() === 'w' ? '0-1' : '1-0') : '½');
    lines.innerHTML = `<div class="pzlines-head"><span>Engine</span></div><div class="pzline" style="cursor:default">${mated ? 'Checkmate. The game is over.' : drawText(end)}</div>`; stamp();
    addGameRow(lines, seq);
    return;
  }
  if (!lines.innerHTML) { lines.innerHTML = '<div class="pzlines-head"><span>Engine</span><span>thinking…</span></div>' + bookHtml(); wireBook(lines); stamp(); }
  if (anOn()) { anLiveStart(fen, seq); return; }
  let list;
  try { list = await topMoves(fen); } catch (e) { list = null; }
  if (seq !== evalSeq || !pz.line || !pz.line[pz.view] || pz.line[pz.view].fen !== fen || pz.mode !== 'review') return;
  if (!list || !list.length) { lines.innerHTML = '<div class="pzlines-head"><span>Engine</span><span>unavailable</span></div>'; return; }
  setEvalBar(winPctWhite(list[0]), fmtEval(list[0]));
  if (linesView === 'explorer' && explorerFits(fen)) { renderExplorer(lines, fen, seq).then(() => { if (seq === evalSeq) stamp(); }); explainFade(); return; }
  renderEngineLines(lines, fen, list, seq, 'Stockfish');
}
function renderEngineLines(lines, fen, list, seq, right) {
  const c = new Chess(fen);
  const stamp = () => { lines.dataset.fen = fen; lines.classList.remove('stale'); };
  const moveNo = c.moveNumber(), white = c.turn() === 'w';
  const bkHere = (() => { const bi = pz.line ? bookInfo(pz.line.map((n) => n.fen), pz.view) : null; return bi && bi.inBook ? bi.moves : []; })();
  lines.innerHTML = linesHead(fen, right) + bookHtml() + list.slice(0, 2).map((ln, k) => {
    const sans = uciLineSan(fen, ln.pv.slice(0, 10));
    let n = moveNo, w = white, txt = '';
    sans.forEach((san, i) => { if (w) txt += `${n}. `; else if (i === 0) txt += `${n}… `; txt += (i === 0 ? `<b>${esc(san)}</b>` : esc(san)) + ' '; if (!w) n++; w = !w; });
    const ahead = ln.mate !== undefined ? ln.mate < 0 : (ln.cp || 0) < 0;
    const icon = sans[0] && bkHere.includes(sans[0]) ? MINI.book : MINI.engine;
    return `<button type="button" class="pzline" data-k="${k}" title="Play this line"><span class="ev ${ahead ? 'b' : ''}">${fmtEval(ln)}</span>${icon}<span class="mv">${txt.trim()}</span></button>`;
  }).join('');
  addGameRow(lines, seq);
  wireBook(lines); wireHead(lines); stamp();
  explainFade();
  lines.querySelectorAll('.pzline[data-k]').forEach((b) => b.addEventListener('click', () => {
    const ln = list[+b.dataset.k]; if (!ln || !panelFresh()) return;
    enterAnalysis({ reply: false });
    pzToken++; // stop any pending engine reply
    const at = pz.view;
    appendUcis(at, ln.pv.slice(0, 10));
    showAt(at + 1, { sound: true });
  }));
}

/* ---------- checkmate effects ---------- */
let mateTimer = null;
const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let toppled = [];
function clearMateFx() {
  clearTimeout(mateTimer);
  toppled.forEach((el) => { el.style.transition = ''; el.style.transform = (el.style.transform || '').replace(/\s*rotate\([^)]*\)/g, ''); el.style.transformOrigin = ''; });
  toppled = [];
  document.querySelectorAll('.sq-badge').forEach((e) => e.remove());
  document.querySelectorAll('.mate-fx').forEach((e) => e.remove());
  $('board').closest('.board-wrap').classList.remove('shake');
}
function kingSquare(c, color) {
  const b = c.board();
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const x = b[r][f]; if (x && x.type === 'k' && x.color === color) return 'abcdefgh'[f] + (8 - r); }
  return null;
}
function mateFx(live) {
  const c = pz.chess, p = pz.list[pz.idx];
  const loser = c.turn(), ksq = kingSquare(c, loser);
  if (!ksq) return;
  pz.baseCustom = new Map([[ksq, 'mated']]); paintMarks();
  markSquare(ksq, 'mate');
  if (!live) return;
  const youWon = p.analysis || (pzBoth && pz.mode === 'review') ? null : loser !== p.color;
  mateTimer = setTimeout(() => playSound(youWon === false ? 'mated' : 'mate'), 260);
}
function renderMoves() {
  const box = $('pzMoves'); if (!box) return;
  let html = '', n = 0;
  const bk = bookInfo(pz.line.map((x) => x.fen));
  pz.line.forEach((node, i) => {
    if (!node.san) return;
    const white = node.color === 'w';
    const moveNo = Math.floor(new Chess(pz.line[i - 1].fen).moveNumber());
    if (white) html += `<span class="mn">${moveNo}.</span>`;
    else if (n === 0 || i === pz.base + 1) html += `<span class="mn">${moveNo}…</span>`;
    if (i === pz.base + 1 && !anOn()) html += '<span class="pzmark" title="Puzzle position">◆</span>';
    html += `<button type="button" data-i="${i}" class="mv ${i <= pz.base ? 'before' : ''} ${i === pz.view ? 'cur' : ''} ${bk && i <= bk.lastIn ? 'bk' : ''}"${bk && i <= bk.lastIn ? ' title="Book move"' : ''}>${esc(node.san)}</button>`;
    n++;
  });
  if (pz.base === pz.line.length - 1 && !anOn()) html += '<span class="pzmark" title="Puzzle position">◆ ?</span>';
  box.innerHTML = html;
  box.querySelectorAll('.mv').forEach((b) => b.addEventListener('click', () => showAt(+b.dataset.i)));
  const cur = box.querySelector('.cur'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('pzFirst').disabled = $('pzBack').disabled = pz.view === 0;
  $('pzFwd').disabled = $('pzLast').disabled = pz.view >= pz.line.length - 1;
  $('pzReview').classList.toggle('hidden', pz.mode !== 'review' || anOn());
  renderPzmTools();
  const egNow = pz.list[pz.idx] && pz.list[pz.idx].endgame;
  $('pzActions').classList.toggle('hidden', (pz.mode === 'review' && !egNow) || anOn());
  $('pzShow').classList.toggle('hidden', !!egNow);
  const tt = $('pzTrainTitle');
  if (tt && pz.train === 'analysis') tt.innerHTML = '<b>Analysis board</b><span class="small muted">Move both sides freely. The engine and book follow along.</span>';
  else if (tt) { tt.innerHTML = pz.train ? `<button type="button" class="linkbtn" id="pzTrainBack">← ${pz.train === 'openings' ? 'Openings' : 'Endgames'}</button><b>${pz.train === 'openings' ? 'Opening drills' : 'Endgame practice'}</b>` : ''; if ($('pzTrainBack')) $('pzTrainBack').onclick = () => openTab(pz.train); }
  $('pzOpp').querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.o === 'both') === pzBoth));
}

function updateMeta() {
  const p = pz.list[pz.idx]; if (!p) return;
  renderClock(p);
  if (p.analysis) { $('pzMeta').innerHTML = ''; $('pzScore').textContent = ''; return; }
  const st = pzState(p);
  const badge = { new: '<span class="pill pzst new">New</span> ', due: '<span class="pill pzst due">Missed before</span> ', later: '<span class="pill pzst due">Missed before</span> ', solved: '<span class="pill pzst solved">Solved</span> ' }[st] || '';
  if (p.endgame) { $('pzMeta').innerHTML = `${badge}<span class="pzm-hide">Endgame ${pz.idx + 1} of ${pz.list.length} · </span>vs ${esc(p.opponent)} · move ${p.moveNo}${p.link ? ` · <a href="${esc(p.link)}" target="_blank" rel="noopener">game ↗</a>` : ''} · <button type="button" class="linkbtn" id="pzToOpenings">← Endgames</button>`; $('pzToOpenings').onclick = () => openTab('endgames'); updateScore(); return; }
  if (p.drill) { $('pzMeta').innerHTML = `${badge}<span class="pzm-hide">Opening drill ${pz.idx + 1} of ${pz.list.length} · </span><b>${esc(p.family)}</b> · move ${p.moveNo} · <button type="button" class="linkbtn" id="pzToOpenings">← Openings</button>`; $('pzToOpenings').onclick = () => openTab('openings'); updateScore(); return; }
  if (p.ext) { const w = EXT.themeWords(p.themes); $('pzMeta').innerHTML = `${badge}<span class="pill practice">Practice</span> Rated ${p.rating}${w.length ? ' · ' + esc(w.join(', ')) : ''} · <a href="https://lichess.org/training/${encodeURIComponent(p.lid)}" target="_blank" rel="noopener">Lichess puzzle ↗</a>`; updateScore(); return; }
  $('pzMeta').innerHTML = `${badge}<span class="pzm-hide">Puzzle ${pz.idx + 1} of ${pz.list.length.toLocaleString()} · </span>move ${p.moveNo} vs ${esc(p.opponent)}${p.date ? ' · ' + esc(p.date) : ''}${p.times > 1 ? ` · <b>${p.times}× in your games</b>` : ''} · <span class="pill ${p.cls}">${p.cls}</span> ${esc(TAGS[p.primary]?.label || '')}${p.link ? ` · <a href="${esc(p.link)}" target="_blank" rel="noopener">game ↗</a>` : ''}`;
  updateScore(); fitPzPhone();
}
const fmtClock = (s) => { s = Math.max(0, s); if (s < 10) return s.toFixed(1) + 's'; s = Math.round(s); const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60; return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`; };
const fmtSpent = (s) => s < 1 ? 'under a second' : s < 60 ? `${Math.round(s)} second${Math.round(s) === 1 ? '' : 's'}` : `${Math.round(s / 60)} min`;
function renderClock(p) {
  const box = $('pzClock'); const c = p && p.clock;
  if (!c || (!c.low && !c.rushed)) { box.className = 'pzclock hidden'; box.innerHTML = ''; return; }
  const opp = c.opp !== null ? `<span class="pzc-opp">Opponent: ${fmtClock(c.opp)}</span>` : '';
  const spent = c.spent !== undefined ? ` You moved in ${fmtSpent(c.spent)}.` : '';
  const why = c.low
    ? `<b>Time trouble.</b> You had <b>${fmtClock(c.left)}</b> left in a ${esc(c.tc)} game.${spent} Low time likely played a part here.`
    : `<b>Quick move.</b> You played this in ${fmtSpent(c.spent)} with <b>${fmtClock(c.left)}</b> still on your clock. Slowing down here might have found it.`;
  const short = c.low
    ? `<b>Time trouble:</b> ${fmtClock(c.left)} left in a ${esc(c.tc)} game`
    : `<b>Quick move:</b> ${fmtSpent(c.spent)} with ${fmtClock(c.left)} left. Slow down here.`;
  box.className = 'pzclock ' + (c.low ? 'low' : 'rushed');
  box.innerHTML = `<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="9" r="5.6"/><path d="M8 6v3.2l2 1.3M6.3 1.8h3.4"/></svg><span class="pzc-long">${why}</span><span class="pzc-short">${short}</span>${opp}`;
}
function setFeedback(html, kind = '') { const f = $('pzFeedback'); f.innerHTML = html; f.className = 'feedback ' + kind; fitPzPhone(); }
// Phone puzzle screen: everything fits on one screen. The message above the board shrinks its text to stay
// within two lines, and the board gives up just enough size for what's under it. The board only ever shrinks
// while the screen size stays the same, so it doesn't jump between puzzles.
const pzPhone = () => window.matchMedia('(max-width: 640px)').matches && document.body.classList.contains('pz-wide') && !$('t-puzzles').classList.contains('hidden');
let pzFitRaf = 0, pzFitKey = '', pzFitMin = Infinity;
function fitPzPhone() { cancelAnimationFrame(pzFitRaf); pzFitRaf = requestAnimationFrame(fitPzPhoneNow); }
function fitPzPhoneNow() {
  const f = $('pzFeedback'), lay = document.querySelector('.pz-layout'), row = lay && lay.querySelector('.board-row');
  if (!pzPhone() || !lay || !row) { if (f) f.style.fontSize = ''; return; }
  // 1. the message: 15px, smaller only if it needs more than two lines
  f.style.fontSize = ''; f.style.display = 'block'; f.style.webkitLineClamp = 'none'; // measured unclamped: clamped boxes report odd heights
  for (let fs = 15; fs > 12 && f.scrollHeight > f.clientHeight + 1; fs -= 0.5) f.style.fontSize = (fs - 0.5) + 'px';
  f.style.display = ''; f.style.webkitLineClamp = '';
  // 2. the board: the space left after everything else (a scrolling panel keeps at least 40px)
  const key = innerWidth + 'x' + innerHeight; if (key !== pzFitKey) { pzFitKey = key; pzFitMin = Infinity; }
  const gap = parseFloat(getComputedStyle(lay).rowGap) || 0, flexy = ['pzExplain', 'pzLines'];
  let used = 0, n = 0;
  const walk = (el) => { for (const c of el.children) {
    const cs = getComputedStyle(c); if (cs.display === 'none' || cs.position === 'fixed') continue;
    if (cs.display === 'contents') { walk(c); continue; }
    n++; if (c === row) { used += row.offsetHeight - row.querySelector('.board-wrap').offsetHeight; continue; }
    used += flexy.includes(c.id) ? 40 : c.offsetHeight;
  } };
  walk(lay);
  if (lay.dataset.mtab === 'solve') used += 60; // room for the Details / Why tabs that appear after solving, so the board doesn't shrink then
  const fit = Math.floor((lay.clientHeight - used - gap * Math.max(0, n - 1)) / 8) * 8;
  const size = Math.max(240, Math.min(lay.clientWidth, fit, pzFitMin));
  pzFitMin = size;
  if (lay.style.getPropertyValue('--pzb') !== size + 'px') { lay.style.setProperty('--pzb', size + 'px'); if (state && state.cg) setTimeout(() => state.cg.redrawAll(), 0); }
}
window.addEventListener('resize', fitPzPhone);
// some code fills the message directly, so refit whenever its text changes
new MutationObserver(fitPzPhone).observe($('pzFeedback'), { childList: true, subtree: true, characterData: true });
function updateScore() {
  if (anOn()) { $('pzScore').textContent = ''; return; }
  if (pz.queue === 'endgames' && pz.egList) { const f = pz.egList.filter((p) => prog.stateOf(p) === 'solved').length; $('pzScore').textContent = `${f} of ${pz.egList.length} endgames converted`; return; }
  if (pz.queue === 'drills' && pz.drillList) { const f = pz.drillList.filter((p) => prog.stateOf(p) === 'solved').length; $('pzScore').textContent = `${f} of ${pz.drillList.length} opening drills fixed`; return; }
  if (!pz.all.length) { $('pzScore').textContent = ''; return; }
  const c = prog.counts(pz.all);
  $('pzScore').textContent = `${c.new} new · ${c.due + c.later} missed · ${c.solved} solved`;
}

// Small tag on a puzzle, endgame or drill you got wrong before
const missedTag = (p) => (['due', 'later'].includes(prog.stateOf(p)) ? ' <span class="pz-again">Missed before</span>' : '');
function loadPuzzle() {
  { const cp = pz.list[pz.idx]; if (cp && !cp.analysis) { pz.recent = (pz.recent || []).filter((x) => x !== prog.puzzleKey(cp)); pz.recent.push(prog.puzzleKey(cp)); if (pz.recent.length > 40) pz.recent.shift(); } }
  pzBoth = prefBoth(); if (!pz.egKeepRecord) pz.missedNow = false; // Try again on a failed endgame: still goes to the back on Next
  loadBook();
  const p = pz.list[pz.idx];
  // a new position is being set up: a soft shuffle of pieces (only when you're looking at the puzzles)
  if (p && !$('t-puzzles').classList.contains('hidden') && !$('report').classList.contains('hidden') && pz.lastShown !== prog.puzzleKey(p)) playSound('shuffle');
  if (p) pz.lastShown = prog.puzzleKey(p);
  pzToken++;
  if (!p) { $('pzFeedback').textContent = 'No puzzles in this group.'; $('pzMeta').textContent = ''; $('pzMoves').innerHTML = ''; if (state.cg) state.cg.set({ fen: '8/8/8/8/8/8/8/8', movable: { color: undefined }, highlight: { custom: new Map() } }); clearMateFx(); return; }
  clearMateFx(); clearTimeout(pz.autoTimer); pz.autoTimer = null; pz.analyzing = false; egClockStop(); pz.egClock = null; anLiveStop();
  if ($('pzExplain')) { $('pzExplain').classList.add('hidden'); $('pzExplain').innerHTML = ''; delete $('pzExplain').dataset.k; }
  pz.marks = new Map(); pz.baseCustom = new Map();
  pz.done = false; pz.mode = 'solve'; pz.mtab = 'info'; pz.moveBadges = new Map(); pz.egShow = false; pz.altTop = null; pz.cont = 'best'; pz.alt = null; pz.recorded = false; pz.hinted = false;
  pz.line = buildLine(p); pz.base = p.analysis ? 0 : pz.line.length - 1; pz.view = p.analysis ? pz.line.length - 1 : pz.base;
  pz.chess = new Chess(p.fen);
  const color = userColor(p);
  const look = cgOptions();
  const cfg = {
    ...look,
    fen: p.fen, orientation: color, turnColor: color, lastMove: pz.line[pz.base].lm || undefined, check: pz.chess.inCheck(),
    movable: { ...look.movable, free: false, color: 'both', dests: dests(pz.chess), events: { after: onUserMove } },
    events: { select: () => { if (pz.mode === 'review' && !pz.analyzing) enterAnalysis(); } },
    highlight: { ...look.highlight, custom: new Map() },
    drawable: { enabled: false, visible: false },
  };
  // Start one move earlier, then play the opponent's move so you see what just happened
  const intro = !p.analysis && pz.base >= 1 && pz.line[pz.base].lm;
  if (intro) {
    const prev = pz.line[pz.base - 1];
    pz.view = pz.base - 1;
    Object.assign(cfg, { fen: prev.fen, lastMove: prev.lm || undefined, check: new Chess(prev.fen).inCheck(), turnColor: color === 'white' ? 'black' : 'white', movable: { ...cfg.movable, color: undefined, dests: new Map() } });
  }
  if (!state.cg) state.cg = Chessground($('board'), cfg); else state.cg.set(cfg);
  if (!state.flashBound) { state.flashBound = true; $('board').addEventListener('mousedown', onBoardPress, true); $('board').addEventListener('touchstart', onBoardPress, { capture: true, passive: true }); window.addEventListener('mouseup', onBoardRelease); window.addEventListener('touchend', onBoardRelease); }
  if (!state.annot) state.annot = new Annotator($('board').closest('.board-wrap'), $('board'), () => state.cg.state.orientation, (marks) => { pz.marks = new Map([...marks].map(([sq, k]) => [sq, 'mk-' + k])); paintMarks(); });
  clearAnnotations(); setAuto([]);
  renderMoves();
  scheduleEval();
  if (intro) {
    const token = pzToken;
    setTimeout(() => { if (token === pzToken && pz.mode === 'solve' && pz.view === pz.base - 1) showAt(pz.base, { sound: true }); }, 650);
  }
  if (p.analysis) {
    pz.mode = 'review'; pz.analyzing = true; pz.done = true; pz.mtab = 'engine';
    showAt(Math.min(p.view ?? pz.line.length - 1, pz.line.length - 1));
    updateMeta();
    return;
  }
  if (p.endgame) {
    pz.mode = 'review'; pz.analyzing = true; pz.done = true; pz.egDone = false; pz.egOver = false; pz.egRecorded = !!pz.egKeepRecord; pz.egKeepRecord = false; pzBoth = false;
    setFeedback((p.goal === 'win'
      ? `<b>Convert the win.</b> You were winning here (${esc(p.evalText)}) but the game ended in a ${p.outcome === 'loss' ? 'loss' : 'draw'}. Win it against the engine.`
      : `<b>Hold the draw.</b> This was holdable (${esc(p.evalText)}) but you lost it. Hold it against the engine for 15 moves.`) + missedTag(p));
    topMoves(pz.line[pz.base].fen).catch(() => {}); // ready to name a stronger first move
    showAt(pz.base);
    updateMeta(); updateScore();
    egTools(); egClockReset(); egClockStart();
    return;
  }
  if (p.drill) setFeedback(`<b>Key moment in your ${esc(p.family)}.</b> In your games you played <b>${esc(p.played)}</b> here${p.times > 1 ? ` (${p.times} times)` : ''}. Find the stronger move.${missedTag(p)}`);
  else setFeedback(`<b>${color === 'white' ? 'White' : 'Black'} to move.</b> ${p.mateIn ? `There's a mate in ${p.mateIn}.` : 'Find the strongest move.'}${p.ext ? ' <span class="pz-again pz-practice" title="A practice puzzle from the Lichess puzzle database, at your level">Practice</span>' : ''}${missedTag(p)}`);
  updateMeta();
  updateScore();
  if (!p.endgame && !p.analysis) verifyPuzzle(p).then(() => { if (pz.list[pz.idx] === p && p.verified && p.verified.ok === false && pz.mode === 'solve' && !pz.done) setFeedback(`${$('pzFeedback').innerHTML}<br><span class="small muted">On a deeper look, ${esc(p.played)} wasn't really a mistake here, so this one won't count against you.</span>`); });
  topMoves(p.fen).catch(() => {}); // get the answers ready while you think
}
const povOf = (p, x) => (p.color === 'w' ? winPctWhite(x) : 100 - winPctWhite(x));
async function onUserMove(orig, dest) {
  const p = pz.list[pz.idx]; if (!p) return;
  const from = pz.view;
  const c = new Chess(pz.line[from].fen);
  const piece = c.get(orig);
  let promo;
  if (piece && piece.type === 'p' && (dest[1] === '8' || dest[1] === '1')) promo = (pz.mode === 'solve' && p.best.slice(0, 4) === orig + dest && p.best[4]) ? p.best[4] : 'q';
  let mv = null;
  try { mv = c.move({ from: orig, to: dest, promotion: promo || 'q' }); } catch (e) { /* illegal */ }
  if (!mv) { showAt(from); return; }
  const uci = mv.from + mv.to + (mv.promotion || '');
  appendUcis(from, [uci]);
  soundForMove(mv);
  showAt(from + 1, { live: true });
  if (p.drill) badgeMove(p, from, mv);
  if (p.analysis) return;
  if (pz.mode === 'review') {
    if (p.endgame && !pz.egDone) return egCheck(p, from + 1, mv);
    if (pzBoth) { const c2 = new Chess(pz.line[pz.view].fen); setFeedback(nodeEnd(pz.view) ? gameOverText(pz.view) : `You're moving both sides. ${c2.turn() === 'w' ? 'White' : 'Black'} to move.`); return; }
    if (mv.color !== p.color) { setFeedback(nodeEnd(pz.view) ? gameOverText(pz.view) : 'Your move.'); return; } // you moved their piece: your turn, no engine reply
    return playOn();
  }

  const token = pzToken;
  if (p._verify && !p.verified) {
    state.cg.set({ movable: { color: undefined, dests: new Map() } });
    setFeedback('Checking your move…');
    await p._verify;
    if (token !== pzToken) return;
  }
  const good = goodMoves(p), me = good && good.find((x) => x[0] === uci || x[0].slice(0, 4) === uci.slice(0, 4) && !x[0][4]);
  if (me) {
    // any good move solves it; then say which moves were better, if any
    const better = good.filter((x) => x !== me && x[2] - me[2] >= BETTER_GAP);
    const also = good.filter((x) => x !== me && !better.includes(x));
    const names = (xs) => xs.map((x) => `<b>${esc(x[1])}</b>`).join(' or ');
    pz.altTop = better.length ? better[0][0] : null;
    const msg = better.length
      ? `✓ You played <b>${esc(mv.san)}</b>. That works! Even better: ${names(better.slice(0, 2))} (green arrow).`
      : `✓ You played <b>${esc(mv.san)}</b>. That's it!${also.length ? ` Also good: ${names(also.slice(0, 2))}.` : ''}`;
    return solved(p, msg, me[3] && me[3].length ? me[3] : [uci]);
  }
  if (uci === p.best || (p.best.length === 4 && uci.slice(0, 4) === p.best)) return solved(p, `✓ You played <b>${esc(mv.san)}</b>. That's it!`, p.pv && p.pv.length ? p.pv : [uci]);
  if (c.isCheckmate()) return solved(p, `✓ You played <b>${esc(mv.san)}</b>. Checkmate!`, [uci]);
  if (p.playedUci && uci === p.playedUci) return wrong(p, mv, token); // the game move is already known to be a mistake
  state.cg.set({ movable: { color: undefined, dests: new Map() } });
  setFeedback('Checking your move…');
  try {
    const list = await topMoves(p.fen);
    if (token !== pzToken) return;
    const bestW = povOf(p, list[0]);
    const hit = list.find((x) => x.move === uci);
    let loss, line;
    if (hit) { loss = bestW - povOf(p, hit); line = hit.pv; }
    else if (list.length >= 3 && bestW - povOf(p, list[list.length - 1]) > 4) loss = 99; // worse than every move in the top list
    else {
      const r = await pzRun((e) => e.analyse(c.fen(), 300));
      if (token !== pzToken) return;
      loss = bestW - povOf(p, r); line = [uci, ...(r.pv || [])];
    }
    if (loss <= 4) {
      // the green arrow: the book move if one of the near-best moves is in the book, else the engine's top move
      let top = p.best, topSan = p.bestSan, src = 'engine';
      const bk = bookInfo(pz.line.slice(0, pz.base + 1).map((n) => n.fen), pz.base);
      if (bk && bk.inBook) for (const x of list) { if (bestW - povOf(p, x) > 4) break; const sx = uciToSan(p.fen, x.move); if (bk.moves.includes(sx) && x.move !== uci) { top = x.move; topSan = sx; src = 'book'; break; } }
      pz.altTop = top;
      return solved(p, `✓ You played <b>${esc(mv.san)}</b>. That works too! The ${src === 'book' ? 'main book move' : "engine's first choice"} is <b>${esc(topSan)}</b> (green arrow).`, line);
    }
  } catch (e) { console.warn('Puzzle check failed', e); }
  if (token === pzToken) wrong(p, mv, token);
}
function wrong(p, mv, token) {
  pzRecord(p, 'missed');
  playSound('wrong');
  setFeedback(`✗ <b>${esc(mv.san)}</b> isn't it${mv.san === p.played ? (p.drill ? ' — that is what you usually play here' : ' — that is what you played in the game') : ''}. Try again.`, 'bad');
  setTimeout(() => { if (token === pzToken && pz.mode === 'solve') { pz.line = pz.line.slice(0, pz.base + 1); showAt(pz.base); } }, 700);
  updateScore();
}
const AUTO_NEXT_MS = 3000;
function solved(p, msg, line) {
  pz.solvedSan = pz.line[pz.base + 1] ? pz.line[pz.base + 1].san : null; pz.solvedUci = line && line[0];
  pzRecord(p, pz.hinted ? 'missed' : 'clean'); pz.done = true; pz.mode = 'review'; pz.solveLine = line; pz.cont = 'best';
  playSound('correct');
  appendUcis(pz.base, line);
  if (pz.view === pz.base + 1 && pz.chess.isCheckmate()) { renderMoves(); scheduleEval(); } // keep the checkmate glow
  else showAt(pz.base + 1);
  const dest = pz.line[pz.base + 1] && pz.line[pz.base + 1].lm ? pz.line[pz.base + 1].lm[1] : null;
  const check = () => { if (dest && pz.view === pz.base + 1) markSquare(dest, 'good'); };
  check();
  pz.solvedMsg = p.ext ? msg : `${msg} ${p.drill ? 'In your games' : 'In the game'} you played <b>${esc(p.played)}</b>${p.playedUci && line && line[0] && line[0].slice(0, 4) !== p.playedUci.slice(0, 4) ? ' <span class="redarrow">(red arrow)</span>' : ''}.`;
  updateScore();
  const hasNext = pz.idx < pz.list.length - 1;
  if (!hasNext) { pz.analyzing = true; setFeedback(`${pz.solvedMsg}<br><span class="small">That was the last puzzle in this set. Step through the line or keep playing.</span>`, 'ok'); showExplain(p); return; }
  // Stay on the puzzle: your game move shows as a red arrow; Forward (or your next move) continues the line
  pz.analyzing = false;
  enterAnalysis({ reply: false });
  showAt(pz.view);
  check();
}
// Stop the automatic move to the next puzzle and look at this one
function enterAnalysis({ reply = true } = {}) {
  if (pz.analyzing || pz.mode !== 'review') return false;
  clearTimeout(pz.autoTimer); pz.autoTimer = null; pz.analyzing = true;
  const cp = pz.list[pz.idx];
  if (cp && cp.endgame) return true;
  setFeedback(pz.solvedMsg || '', 'ok');
  showExplain(cp);
  // Play the opponent's reply so it's straight back to you
  if (reply && !pzBoth && pz.view === pz.base + 1) {
    const token = pzToken;
    setTimeout(() => {
      if (token !== pzToken || pz.view !== pz.base + 1) return;
      if (pz.line.length > pz.base + 2) showAt(pz.base + 2, { sound: true });
      else playOn();
    }, 350);
  }
  return true;
}
// Small badge in the corner of a square (green check for a correct move)
// Opening drills: a small badge on the piece you just moved, saying if it's a book move or the engine's top choice
function paintMoveBadge() {
  document.querySelectorAll('.sq-badge.book, .sq-badge.engine').forEach((e) => e.remove());
  const b = pz.moveBadges && pz.moveBadges.get(pz.view);
  if (b && state.cg) markSquare(b.sq, b.kind);
}
async function badgeMove(p, from, mv) {
  const at = from + 1, uci = mv.from + mv.to + (mv.promotion || ''), fen = pz.line[from].fen;
  let kind = null;
  const bk = bookInfo(pz.line.slice(0, from + 1).map((n) => n.fen), from);
  if (bk && bk.inBook && bk.moves.includes(mv.san)) kind = 'book';
  else { try { const list = await topMoves(fen); if (list && list[0] && list[0].move === uci) kind = 'engine'; } catch (e) { /* engine busy */ } }
  if (!kind || pz.list[pz.idx] !== p || !pz.line[at] || pz.line[at].uci !== uci) return;
  if (!pz.moveBadges) pz.moveBadges = new Map();
  pz.moveBadges.set(at, { kind, sq: mv.to, uci });
  if (pz.view === at) paintMoveBadge();
}
function markSquare(sq, kind) {
  if (kind === 'good' && pz.list[pz.idx] && pz.list[pz.idx].drill) return; // drills show the book / engine badge there instead
  document.querySelectorAll('.sq-badge.' + kind).forEach((e) => e.remove());
  const white = state.cg.state.orientation === 'white';
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
  const col = white ? f : 7 - f, row = white ? 7 - r : r;
  const el = document.createElement('div');
  el.className = 'sq-badge ' + kind;
  el.style.left = (col * 12.5) + '%'; el.style.top = (row * 12.5) + '%';
  el.innerHTML = kind === 'mate'
    ? '<span aria-label="Checkmate">#</span>'
    : kind === 'book' ? '<span title="Book move" aria-label="Book move"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.6c2.3-.8 4.6-.6 6 .7v9.1c-1.4-1.2-3.7-1.4-6-.7zM14.5 3.6c-2.3-.8-4.6-.6-6 .7v9.1c1.4-1.2 3.7-1.4 6-.7z" fill="#fff"/></svg></span>'
    : kind === 'engine' ? '<span title="Engine\'s top move" aria-label="Engine\'s top move"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.6 1 3.5 9.2h4L6.4 15l6.1-8.2h-4z" fill="#fff"/></svg></span>'
    : '<span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.6l3.2 3.1L13 4.6" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  $('board').closest('.board-wrap').appendChild(el);
}
function setOpponent(both) {
  enterAnalysis({ reply: false });
  pzBoth = both;
  try { localStorage.setItem('wsc-pz-opp', both ? 'both' : 'engine'); } catch (e) { /* ignore */ }
  pzToken++; // cancel any pending engine reply
  showAt(pz.view);
  const c = new Chess(pz.line[pz.view].fen);
  setFeedback(both ? `You're moving both sides. ${c.turn() === 'w' ? 'White' : 'Black'} to move.` : 'The engine answers your moves.');
}
function setCont(kind) {
  const p = pz.list[pz.idx]; if (!p || pz.mode !== 'review') return;
  enterAnalysis({ reply: false });
  pz.cont = kind; pzToken++;
  appendUcis(pz.base, kind === 'game' ? (p.gameNext || []) : (pz.solveLine || p.pv || []));
  showAt(pz.base + 1, { sound: true });
  $('pzCont').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === kind));
  setFeedback(kind === 'game'
    ? `What happened in your game: you played <b>${esc(p.played)}</b>${p.replySan ? ` and the best reply was ${esc(p.replySan)}` : ''}. Step through with the arrows.`
    : `The engine's line: <b>${esc(lineFrom({ ...p, pvSan: uciLineSan(p.fen, pz.solveLine || p.pv || []) }))}</b>`);
}
function uciLineSan(fen, ucis) {
  const c = new Chess(fen); const out = [];
  for (const u of ucis) { let mv = null; try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { /* stop */ } if (!mv) break; out.push(mv.san); }
  return out;
}
function gameOverText(i) {
  const end = nodeEnd(i), c = new Chess(pz.line[i].fen);
  if (end === 'checkmate') return `<b>Checkmate.</b> ${c.turn() === pz.list[pz.idx].color ? 'The engine got you.' : 'Nicely played!'}`;
  return drawText(end);
}
// Endgame practice: after each of your moves the engine checks you're still winning (or still holding), then replies
// The engine's reply in endgame practice. Full Stockfish plays the best move. Lower levels pick at random
// among moves close to the best (closer as the level rises), favouring better ones. They never give away a piece
// (no reply more than 2.5 pawns worse than the best) and never miss a mate they have.
const EG_SLACK = [0, [12, 250], [9, 180], [6, 120], [4, 80], [2, 40], [1, 15], [0, 0]]; // [win% , centipawns]
function egPickReply(p, list, lvl) {
  if (lvl >= PR.EG_MAX || list.length < 2) return list[0].move;
  const opp = (x) => 100 - povOf(p, x); // the engine's own winning chances
  const cpOpp = (x) => (x.mate !== undefined && x.mate !== null ? ((p.color === 'w') === (x.mate < 0) ? 10000 : -10000) : (p.color === 'w' ? -x.cp : x.cp));
  const best = list[0];
  if (best.mate !== undefined && best.mate !== null && (p.color === 'w') === (best.mate < 0)) return best.move; // it has a mate: it plays it
  const [dw, dcp] = EG_SLACK[lvl];
  const ok = list.filter((x) => opp(best) - opp(x) <= dw && cpOpp(best) - cpOpp(x) <= dcp);
  if (ok.length < 2) return best.move;
  const wts = ok.map((x) => 1 / (1 + Math.max(0, opp(best) - opp(x))));
  let r = Math.random() * wts.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ok.length; i++) { r -= wts[i]; if (r <= 0) return ok[i].move; }
  return ok[0].move;
}
async function egCheck(p, at, mv) {
  const token = pzToken, c = new Chess(pz.line[at].fen);
  state.cg.set({ movable: { color: undefined, dests: new Map() } });
  egClockStop();
  if (pz.egClock && pz.egClock.on && !pz.egOver) pz.egClock.left += pz.egClock.inc * 1000;
  const finish = (ok, msg) => egFinish(p, ok, msg);
  if (c.isCheckmate()) return finish(true, `✓ <b>${esc(mv.san)}</b> is checkmate. Converted!`);
  { const end = nodeEnd(at); if (end) return p.goal === 'win' ? finish(false, `<b>${esc(mv.san)}</b> ends it in a draw. ${DRAW_WHY[end]}, so the win slipped away. Press ◀ to try another move.`) : finish(true, `✓ Draw. ${DRAW_WHY[end]}. You held it!`); }
  setFeedback('Checking…');
  let ev;
  let replies;
  const lvl = PR.egLevel();
  try { replies = await pzRun((e) => (lvl >= PR.EG_MAX ? e.analyse(c.fen(), 500).then((x) => [{ ...x, move: x.best }]) : e.analyseMulti(c.fen(), 500, 4))); } catch (e) { setFeedback("The engine isn't ready. Try again in a moment."); showAt(at); return; }
  if (!replies || !replies.length) { showAt(at); return; }
  ev = { ...replies[0], best: egPickReply(p, replies, lvl) }; // judged against best defence; the reply depends on the level
  if (token !== pzToken || pz.view !== at) return;
  const w = povOf(p, ev), evs = (() => { const x = p.color === 'w' ? ev : { cp: -ev.cp, mate: ev.mate !== undefined ? -ev.mate : undefined }; return fmtEval(x); })();
  const mine = Math.ceil(at / 2);
  if (p.goal === 'win' && w < 70) return finish(false, `<b>${esc(mv.san)}</b> lets it slip: the engine now rates it ${evs}. Press ◀ to try another move.`);
  if (p.goal === 'draw' && w < 30) return finish(false, `<b>${esc(mv.san)}</b> loses: the engine now rates it ${evs}. Press ◀ to try another move.`);
  if (p.goal === 'win' && w >= 97 && mine >= 3) return finish(true, `✓ Converted! After <b>${esc(mv.san)}</b> the engine rates it ${evs}. The rest is technique.`);
  if (p.goal === 'draw' && mine >= 15) return finish(true, `✓ Held for 15 moves (${evs}). That's a draw.`);
  // your move kept it: name a clearly stronger one if the engine (looking while you thought) found one
  let tip = '';
  try {
    const list = await Promise.race([topMoves(pz.line[at - 1].fen), new Promise((r) => setTimeout(() => r(null), 60))]);
    const top = list && list[0], uci = mv.from + mv.to + (mv.promotion || '');
    const mateFor = (x) => (x && x.mate !== undefined && x.mate !== null && (p.color === 'w') === (x.mate > 0) ? Math.abs(x.mate) : 0);
    if (top && top.move.slice(0, 4) !== uci.slice(0, 4)) {
      const san = esc(uciToSan(pz.line[at - 1].fen, top.move));
      if (povOf(p, top) - w >= 5) tip = ` Stronger was <b>${san}</b>.`;
      else if (mateFor(top) && !mateFor(ev)) tip = ` Faster was <b>${san}</b> (mate in ${mateFor(top)}).`;
    }
  } catch (e) { /* no tip */ }
  if (token !== pzToken || pz.view !== at) return;
  const reply = ev.best;
  if (!reply) { showAt(at); return; }
  await new Promise((r) => setTimeout(r, 300));
  if (token !== pzToken || pz.view !== at) return;
  appendUcis(at, [reply]);
  showAt(at + 1, { sound: true });
  const c2 = new Chess(pz.line[at + 1].fen);
  if (c2.isCheckmate()) return finish(false, 'Checkmate. The engine got you. Press ◀ to try again.');
  { const end = nodeEnd(at + 1); if (end) return p.goal === 'win' ? finish(false, `Draw. ${DRAW_WHY[end]}, so the win slipped away. Press ◀ to try again.`) : finish(true, `✓ Draw. ${DRAW_WHY[end]}. You held it!`); }
  setFeedback(`${p.goal === 'win' ? 'Still winning' : 'Still holding'} (${evs}).${tip} Your move.${p.goal === 'draw' ? ` ${mine} of 15.` : ''}`);
  topMoves(pz.line[at + 1].fen).catch(() => {}); // look at your options while you think
  egClockStart();
}
const egLevelName = (l) => (l >= PR.EG_MAX ? 'Full Stockfish' : `${PR.EG_LEVELS[l]} strength`);
function egFinish(p, ok, msg) {
  egClockStop();
  const first = !pz.egOver; pz.egOver = true;
  // each try moves the engine's level: up when you convert or hold, down when it slips
  if (first) {
    const { from, to } = PR.egResult(ok);
    if (to !== from) msg += ` <span class="small eg-lvlchg">${to > from ? `Engine steps up: <b>${egLevelName(to)}</b>.` : `Engine eases off: <b>${egLevelName(to)}</b>.`}</span>`;
    egTools();
  }
  if (!pz.egRecorded) { pz.egRecorded = true; pzRecord(p, ok ? 'clean' : 'missed'); }
  if (ok) { pz.egDone = true; pz.egShow = true; }
  else pz.egShow = true;
  playSound(ok ? 'correct' : 'wrong');
  // a failed try: a button to start the position over (the ◀ arrows still let you try another move from where it went wrong)
  setFeedback(ok ? msg : `${msg.replace(/ Press ◀ to try (another move|again)\./, '')}<div class="eg-retry"><button type="button" class="btn an-btn" id="egRetry">↻ Try again</button>${pz.egClock && pz.egClock.flagged ? '' : `<span class="small muted">or press ◀ to replay from the slip${first && pz.egClock && pz.egClock.on ? ' (no clock)' : ''}</span>`}</div>`, ok ? 'ok' : 'bad');
  if (!ok) $('egRetry').onclick = () => { pz.egKeepRecord = true; loadPuzzle(); };
  renderPzmTools();
  showAt(pz.view); updateScore(); egClockRender();
}
/* ---------- endgame clock: optional time control for the endgame trainer ---------- */
// Clock choices: off, 1+0, 1+1, or the clock from the real game (the time you had left there, plus its increment)
const fmtTc = (tc) => `${tc.base % 60 ? tc.base + 's' : tc.base / 60}+${tc.inc}`;
let egClockMode = (() => { try { const v = localStorage.getItem('wsc-eg-clock'); return ['off', '1+0', '1+1', 'game'].includes(v) ? v : v === '60' ? '1+0' : 'off'; } catch (e) { return 'off'; } })();
function egClockSpec(p) {
  if (egClockMode === '1+0') return { base: 60, inc: 0 };
  if (egClockMode === '1+1') return { base: 60, inc: 1 };
  if (egClockMode === 'game' && p && p.tc) return { base: p.left != null ? Math.max(1, p.left) : p.tc.base, inc: p.tc.inc, game: true };
  return null;
}
function egTools() {
  const box = $('egTools'); if (!box) return;
  const p = pz.list[pz.idx], tc = p && p.tc;
  const opts = [['off', 'Off'], ['1+0', '1 min'], ['1+1', '1 + 1'], ['game', tc ? `Game (${fmtTc(tc)})` : 'Game']];
  const spec = egClockSpec(p);
  let note = '';
  if (egClockMode === 'game' && !tc) note = "This game didn't record a clock, so it's untimed.";
  else if (spec && spec.game) note = p.left != null ? `You start with the ${fmtClock(spec.base)} you had left in the game${spec.inc ? `, +${spec.inc}s a move` : ''}.` : `The game's full clock${spec.inc ? `, +${spec.inc}s a move` : ''}.`;
  else if (spec) note = `${spec.inc ? `+${spec.inc}s a move. ` : ''}Run out and the try counts as a miss.`;
  const lvl = PR.egLevel();
  box.innerHTML = `<div class="an-row eg-lvl-row"><span class="small muted">Engine</span><span class="eg-lvl" title="The engine gets stronger as you convert endgames and eases off when one slips">${lvl >= PR.EG_MAX ? 'Full Stockfish' : `${esc(PR.EG_LEVELS[lvl])} strength`}<span class="eg-lvl-dots" aria-hidden="true">${Array.from({ length: PR.EG_MAX }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span></span></div><div class="an-row"><span class="small muted">Clock</span><div class="seg small" id="egClockSeg" role="group" aria-label="Time control">${opts.map(([v, l]) => `<button type="button" data-s="${v}" class="${v === egClockMode ? 'on' : ''}"${v === 'game' && !tc ? ' title="No clock was recorded for this game"' : ''}>${l}</button>`).join('')}</div><span class="eg-clock hidden" id="egClockNum" role="timer" aria-live="off"></span></div>${note ? `<span class="small muted">${note}</span>` : ''}`;
  box.querySelectorAll('#egClockSeg button').forEach((b) => b.addEventListener('click', () => {
    egClockMode = b.dataset.s; try { localStorage.setItem('wsc-eg-clock', egClockMode); } catch (e) { /* ignore */ }
    // a new clock starts the position over
    if (pz.line && pz.line.length - 1 > pz.base || pz.egOver) { pz.egKeepRecord = pz.egRecorded; loadPuzzle(); }
    else { egTools(); egClockReset(); egClockStart(); }
  }));
}
function egClockReset() { egClockStop(); const sp = egClockSpec(pz.list[pz.idx]); pz.egClock = { on: !!sp, left: sp ? sp.base * 1000 : 0, inc: sp ? sp.inc : 0, timer: null, last: 0 }; egClockRender(); }
function egClockRender() {
  const el = $('egClockNum'); if (!el) return;
  const c = pz.egClock;
  if (!c || !c.on) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.textContent = fmtClock(c.left / 1000);
  el.classList.toggle('low', c.left < 10000);
  el.classList.toggle('run', !!c.timer);
  el.classList.toggle('flag', !!c.flagged);
}
function egClockStart() {
  const c = pz.egClock, p = pz.list[pz.idx];
  if (!c || !c.on || c.timer || pz.egOver || !p || !p.endgame) return;
  c.last = performance.now();
  c.timer = setInterval(() => {
    const now = performance.now(); c.left -= now - c.last; c.last = now;
    if ($('t-puzzles').classList.contains('hidden') || pz.list[pz.idx] !== p) { egClockStop(); return; }
    if (c.left <= 0) { c.left = 0; c.flagged = true; egClockStop(); pzToken++; egFinish(p, false, `<b>✗ Out of time. Puzzle failed.</b> ${p.goal === 'win' ? 'The win slipped away on the clock.' : 'The clock ran out before you held the draw.'}`); return; }
    egClockRender();
  }, 100);
  egClockRender();
}
function egClockStop() { const c = pz.egClock; if (c && c.timer) { clearInterval(c.timer); c.timer = null; } egClockRender(); }
async function playOn() {
  const token = pzToken, at = pz.view;
  const c = new Chess(pz.line[at].fen);
  if (nodeEnd(at)) { setFeedback(gameOverText(at), c.isCheckmate() && c.turn() !== pz.list[pz.idx].color ? 'ok' : ''); return; }
  setFeedback('Engine is thinking…');
  try {
    const r = await pzRun((e) => e.analyse(c.fen(), 400));
    if (token !== pzToken || pz.view !== at || pz.line.length - 1 !== at || !r.best) return;
    appendUcis(at, [r.best]);
    showAt(at + 1, { sound: true });
    const c2 = new Chess(pz.line[at + 1].fen);
    setFeedback(nodeEnd(at + 1) ? gameOverText(at + 1) : 'Playing it out against the engine. Your move.');
  } catch (e) { setFeedback('The engine could not reply. Try again.'); }
}
function lineFrom(p) {
  const startNo = p.moveNo; let out = ''; let n = startNo; let white = p.color === 'w';
  p.pvSan.forEach((s, i) => { if (white) out += `${n}. ${s} `; else out += (i === 0 ? `${n}… ` : '') + s + ' '; if (!white) n++; white = !white; });
  return out.trim();
}
// Next. A puzzle, endgame or drill you just missed goes to the back of the list, so you meet it again after the rest
$('pzNext').addEventListener('click', () => {
  const cur = pz.list[pz.idx];
  if (pz.missedNow && cur && ['next', 'endgames', 'drills'].includes(pz.queue) && pz.idx < pz.list.length - 1) {
    pz.list.splice(pz.idx, 1); pz.list.push(cur); reorderFrom(pz.idx); maybeExt(pz.idx); avoidRecent(pz.idx); loadPuzzle(); return;
  }
  if (pz.idx < pz.list.length - 1 || (pzSrc.ext && (pz.queue || 'next') === 'next')) { pz.idx++; reorderFrom(pz.idx); maybeExt(pz.idx); if (pz.idx >= pz.list.length) { pz.idx--; return; } if ((pz.queue || 'next') === 'next') avoidRecent(pz.idx); loadPuzzle(); }
});
$('pzPrev').addEventListener('click', () => { if (pz.idx > 0) { pz.idx--; loadPuzzle(); } });
/* ---------- phone puzzle screen: header, settings sheet, bottom toolbar ---------- */
function pzmSheet(open) {
  document.querySelector('.pz-side').classList.toggle('sheet-open', open);
  $('pzmScrim').classList.toggle('on', open);
  $('pzmGear').setAttribute('aria-expanded', String(open));
  const t = $('pzThemes'); if (open && t && !t.classList.contains('hidden')) t.open = true; // the sheet is the settings page: show the list right away
}
$('pzmBack').addEventListener('click', () => openTab(pz.train && pz.train !== 'analysis' ? pz.train : 'overview'));
$('pzmGear').addEventListener('click', () => pzmSheet(!document.querySelector('.pz-side').classList.contains('sheet-open')));
$('pzmScrim').addEventListener('click', () => pzmSheet(false));
// Pull the sheet down to close it: once it's scrolled to the top, keep dragging down and it follows your finger
(function sheetDrag() {
  const sheet = document.querySelector('.pz-side .pz-top'), scrim = $('pzmScrim');
  if (!sheet) return;
  let anchor = null, lastY = 0, lastT = 0, vel = 0, dy = 0, tracking = false;
  const isOpen = () => sheet.parentElement.classList.contains('sheet-open');
  const reset = () => { sheet.style.transition = ''; sheet.style.transform = ''; scrim.style.opacity = ''; };
  sheet.addEventListener('touchstart', (e) => {
    if (!isOpen() || e.touches.length !== 1) return;
    tracking = true; anchor = null; dy = 0; vel = 0; lastY = e.touches[0].clientY; lastT = e.timeStamp;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const y = e.touches[0].clientY;
    vel = (y - lastY) / Math.max(1, e.timeStamp - lastT); lastY = y; lastT = e.timeStamp;
    if (anchor === null) {
      if (sheet.scrollTop > 0 || vel <= 0) return; // still scrolling the list
      anchor = y; sheet.style.transition = 'none';
    }
    dy = Math.max(0, y - anchor);
    if (dy > 0) e.preventDefault();
    sheet.style.transform = `translateY(${dy}px)`;
    scrim.style.opacity = String(Math.max(0, 1 - dy / (sheet.offsetHeight || 600)));
  }, { passive: false });
  const end = () => {
    if (!tracking) return; tracking = false;
    if (anchor === null) return;
    sheet.style.transition = 'transform .2s ease-out';
    if (dy > Math.min(140, sheet.offsetHeight * 0.25) || (vel > 0.6 && dy > 30)) {
      sheet.style.transform = `translateY(${sheet.offsetHeight}px)`; scrim.style.transition = 'opacity .2s'; scrim.style.opacity = '0';
      setTimeout(() => { pzmSheet(false); reset(); scrim.style.transition = ''; }, 200);
    } else { sheet.style.transform = ''; scrim.style.opacity = ''; setTimeout(reset, 220); }
  };
  sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
})();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('pzmScrim').classList.contains('on')) pzmSheet(false); });
$('pzmBoard').addEventListener('click', () => { pzmSheet(false); openBoardSettings(); });
$('pzmRetry').addEventListener('click', () => { const b = $('egRetry'); if (b) b.click(); else { pz.egKeepRecord = true; loadPuzzle(); } });
[['pzmHint', 'pzHint'], ['pzmShow', 'pzShow'], ['pzmPrev', 'pzBack'], ['pzmFwd', 'pzFwd'], ['pzmNext', 'pzNext']].forEach(([a, b]) => $(a).addEventListener('click', () => $(b).click()));
function renderPzmTools() {
  const review = pz.mode === 'review';
  $('pzmTabs').classList.toggle('hidden', !review);
  const lay = document.querySelector('.pz-layout');
  if (lay) lay.dataset.mtab = review ? (pz.mtab || 'info') : 'solve';
  $('pzmTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === (pz.mtab || 'info')));
  const isEg = pz.list[pz.idx] && pz.list[pz.idx].endgame;
  // a failed endgame (slipped or out of time): Try again takes Hint's place (the message box is too short for its button)
  const egFailed = !!(isEg && pz.egOver && !pz.egDone);
  $('pzmHint').classList.toggle('hidden', (review && !isEg) || egFailed); $('pzmShow').classList.toggle('hidden', review);
  $('pzmRetry').classList.toggle('hidden', !egFailed);
  $('pzmPrev').disabled = $('pzBack').disabled; $('pzmFwd').disabled = $('pzFwd').disabled;
  $('pzmNext').disabled = pz.idx >= pz.list.length - 1 && !(pzSrc.ext && (pz.queue || 'next') === 'next');
  $('pzmCount').textContent = pz.list.length ? `${(pz.idx + 1).toLocaleString()} / ${pz.list.length.toLocaleString()}` : '';
  if ($('pzmLabel')) $('pzmLabel').textContent = pz.queue === 'analysis' ? 'Analysis' : pz.queue === 'drills' ? 'Drills' : pz.queue === 'endgames' ? 'Endgames' : 'Puzzles';
  if (anOn()) { $('pzmHint').classList.add('hidden'); $('pzmShow').classList.add('hidden'); $('pzmCount').textContent = ''; }
  fitPzPhone();
}
$('pzmTabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pz.mtab = b.dataset.m; renderPzmTools(); }));
// Mouse wheel scrolls the move list sideways (it has no visible scrollbar)
$('pzMoves').addEventListener('wheel', (e) => { const el = $('pzMoves'); if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) { el.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
$('pzFirst').addEventListener('click', () => { enterAnalysis({ reply: false }); showAt(0); });
$('pzBack').addEventListener('click', () => { enterAnalysis({ reply: false }); showAt(pz.view - 1); });
$('pzFwd').addEventListener('click', () => { enterAnalysis({ reply: false }); showAt(pz.view + 1, { sound: true }); });
$('pzLast').addEventListener('click', () => { enterAnalysis({ reply: false }); showAt(pz.line.length - 1); });
$('pzCont').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setCont(b.dataset.c)));
$('pzOpp').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setOpponent(b.dataset.o === 'both')));
document.addEventListener('keydown', (e) => {
  if ($('t-puzzles').classList.contains('hidden') || $('report').classList.contains('hidden') || !pz.line) return;
  if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('.bs-backdrop:not(.hidden)')) return;
  const k = { ArrowLeft: () => showAt(pz.view - 1), ArrowRight: () => showAt(pz.view + 1, { sound: true }), Home: () => showAt(0), End: () => showAt(pz.line.length - 1) }[e.key];
  if (k) { e.preventDefault(); enterAnalysis({ reply: false }); k(); }
});
// Hint for the position on the board right now: light up the square of the piece to move
$('pzHint').addEventListener('click', async () => {
  const p = pz.list[pz.idx]; if (!p) return;
  let fen, best;
  if (pz.mode === 'solve') {
    if (pz.view !== pz.base) showAt(pz.base);
    if (!p.verified) { const t = pzToken; setFeedback('Finding a hint…'); await verifyPuzzle(p); if (t !== pzToken) return; }
    pz.hinted = true; fen = p.fen; best = p.best;
  } else {
    enterAnalysis({ reply: false });
    if (!canMoveAt(pz.view)) { setFeedback('Hints work on positions where you have a move to make. Step to one with the arrows.'); return; }
    fen = pz.line[pz.view].fen;
    const token = pzToken, at = pz.view;
    setFeedback('Finding a hint…');
    try { best = (await topMoves(fen))[0]?.move; } catch (e) { best = null; }
    if (token !== pzToken || at !== pz.view) return;
    if (!best) { setFeedback('No hint available here.'); return; }
  }
  const from = best.slice(0, 2);
  const piece = new Chess(fen).get(from);
  const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  setAuto([]);
  pz.baseCustom = new Map([[from, 'hint']]); paintMarks();
  const theme = pz.mode === 'solve' ? ({ missedMate: 'There is a forced mate.', missedFork: 'Look for a fork.', missedWin: 'Something is free to take.', missedTactic: 'Look at checks and captures.' }[p.primary] || '') : '';
  setFeedback(`Hint: move your <b>${names[piece?.type] || 'piece'}</b> on ${from}. ${theme}`);
});
$('pzShow').addEventListener('click', async () => {
  const p = pz.list[pz.idx]; if (!p) return;
  if (!p.verified) { const t = pzToken; setFeedback('Checking the answer…'); await verifyPuzzle(p); if (t !== pzToken) return; }
  pzToken++;
  pzRecord(p, 'missed'); pz.done = true; pz.mode = 'review'; pz.analyzing = true; pz.cont = 'best'; pz.solveLine = p.pv && p.pv.length ? p.pv : [p.best];
  appendUcis(pz.base, pz.solveLine);
  showAt(pz.base);
  pz.solvedSan = p.bestSan; pz.solvedUci = p.best;
  const also = (goodMoves(p) || []).filter((x) => x[0].slice(0, 4) !== p.best.slice(0, 4)).slice(0, 2);
  setFeedback(`Answer: <b>${esc(p.bestSan)}</b>${also.length ? ` (${also.map((x) => `<b>${esc(x[1])}</b>`).join(' or ')} also works)` : ''}.${p.ext ? '' : ` In the game you played ${esc(p.played)}.`}<br><span class="small">Press ▶ to play through the line, or make your own moves.</span>`);
  showExplain(p);
  updateScore();
});

/* ---------- analysis board: a free board, both sides, engine + book following along ---------- */
const AN_KEY = 'wsc-analysis';
const anOn = () => { const p = pz.list && pz.list[pz.idx]; return !!(p && p.analysis); };
function anSave() {
  const p = pz.list[pz.idx]; if (!p || !p.analysis) return;
  try { localStorage.setItem(AN_KEY, JSON.stringify({ start: pz.line[0].fen, ucis: pz.line.slice(1).map((n) => n.uci), view: pz.view, color: p.color })); } catch (e) { /* ignore */ }
}
function anLoadSaved() { try { return JSON.parse(localStorage.getItem(AN_KEY) || 'null'); } catch (e) { return null; } }
// start: FEN to start from; ucis: moves played from there; view: which move to show
function openAnalysis({ start, ucis = [], view, color } = {}) {
  if (!start) { const s = anLoadSaved(); if (s && s.start) ({ start, ucis = [], view, color } = s); }
  try { new Chess(start); } catch (e) { start = undefined; ucis = []; view = undefined; }
  const c = new Chess(start || undefined); // undefined = the normal starting position
  const startFen = c.fen();
  const good = [];
  for (const u of ucis || []) { let mv = null; try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }); } catch (e) { /* stop */ } if (!mv) break; good.push(u); }
  const p = { analysis: true, key: 'analysis', fen: c.fen(), priorFen: startFen, prior: good, color: color || (new Chess(startFen).turn()), view, played: '', best: null, pv: [], tags: [], cls: '' };
  pz.anItem = p;
  pz.list = [p]; pz.idx = 0; pz.queue = 'analysis'; pz.train = 'analysis';
  openTab('puzzles', { train: 'analysis' });
  loadPuzzle();
  anTools();
}
function anFeedback() {
  const c = new Chess(pz.line[pz.view].fen);
  if (c.isCheckmate()) return setFeedback(`<b>Checkmate.</b> ${c.turn() === 'w' ? 'Black' : 'White'} wins.`, 'ok');
  { const end = nodeEnd(pz.view); if (end) return setFeedback(drawText(end)); }
  const moves = pz.line.length - 1;
  setFeedback(`<b>${c.turn() === 'w' ? 'White' : 'Black'} to move.</b> ${moves ? `<span class="small muted">Move ${pz.view} of ${moves}. Make a move to start a new line from here.</span>` : '<span class="small muted">Make a move for either side.</span>'}`);
}
// Analysis board: a live search that goes deeper and deeper, redrawing the eval, lines and arrows as it improves
let anLive = null, anLast = null;
function anLiveStop() { if (anLive) { anLive.stop(); anLive = null; } }
function anLiveStart(fen, seq) {
  anLiveStop();
  let eng = null, timer = null, latest = null;
  const live = { stopped: false, stop() { this.stopped = true; clearTimeout(timer); if (eng) eng.stop(); } };
  anLive = live;
  const current = () => seq === evalSeq && anOn() && pz.line && pz.line[pz.view] && pz.line[pz.view].fen === fen;
  const draw = (final) => {
    timer = null;
    if (!latest || !latest.list.length || !current()) return;
    const { list, depth } = latest, lines = $('pzLines');
    anLast = { fen, list };
    // don't swap the buttons out from under a click
    if (!final && lines.querySelector(':active')) { timer = setTimeout(() => draw(false), 150); return; }
    setEvalBar(winPctWhite(list[0]), fmtEval(list[0]));
    anArrows(list, fen);
    const right = `Stockfish · depth ${depth}${final ? '' : ' <span class="an-live" title="Still thinking"></span>'}`;
    if (linesView === 'explorer' && explorerFits(fen)) {
      if (!lines.querySelector('.pzline') || lines.dataset.fen !== fen) renderExplorer(lines, fen, seq).then(() => { if (seq === evalSeq) { lines.dataset.fen = fen; lines.classList.remove('stale'); } });
      return;
    }
    renderEngineLines(lines, fen, list, seq, right);
  };
  pzRun((e) => {
    if (live.stopped) return null;
    eng = e;
    return e.analyseLive(fen, 3, (list, depth) => {
      if (live.stopped || depth < 6) return;
      latest = { list, depth };
      if (!timer) timer = setTimeout(() => draw(false), 220);
    }, { depth: 24, movetime: 12000 });
  }).then((res) => {
    if (!res) return;
    clearTimeout(timer);
    if (res.list.length) latest = res;
    if (anLive === live) anLive = null;
    if (!live.stopped || current()) draw(true);
  }).catch(() => { if (current()) $('pzLines').innerHTML = '<div class="pzlines-head"><span>Engine</span><span>unavailable</span></div>'; });
}
// Live suggestion arrows: the engine's top move, plus any other moves that are nearly as good (fainter)
// how many engine arrows to draw: 0 (off) to 3; default is just the top move
let anArrowN = (() => { try { const v = localStorage.getItem('wsc-an-arrows'); return v === null ? 1 : Math.max(0, Math.min(3, parseInt(v, 10) || 0)); } catch (e) { return 1; } })();
function anArrows(list, fen) {
  if (!anOn()) return;
  if (!anArrowN || !list || !list.length || (pz.line[pz.view] && pz.line[pz.view].fen === fen && nodeEnd(pz.view))) { setAuto([]); return; }
  const shapes = [], seen = new Set(), op = [0.85, 0.5, 0.32];
  list.slice(0, anArrowN).forEach((x, i) => {
    if (!x.move || seen.has(x.move.slice(0, 4))) return;
    seen.add(x.move.slice(0, 4));
    shapes.push({ orig: x.move.slice(0, 2), dest: x.move.slice(2, 4), brush: 'blue', opacity: op[i] });
  });
  setAuto(shapes.reverse()); // best arrow drawn last, on top
}
function anTools() {
  const box = $('anTools'); if (!box) return;
  box.innerHTML = `<div class="an-row">
      <button type="button" class="btn secondary an-btn" id="anFlip" title="Flip the board">⇅ Flip</button>
      <button type="button" class="btn secondary an-btn" id="anLoadBtn" aria-expanded="false">Load FEN/PGN</button>
      <button type="button" class="btn ghost an-btn" id="anReset" title="Back to the starting position">↺ Reset</button>
    </div>
    <div class="an-row"><span class="small muted">Engine arrows</span><div class="seg small" id="anArrowSeg" role="group" aria-label="How many engine arrows">${[[0, 'Off'], [1, 'Best'], [2, 'Top 2'], [3, 'Top 3']].map(([v, l]) => `<button type="button" data-n="${v}" class="${v === anArrowN ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="an-load hidden" id="anLoad">
      <textarea id="anText" rows="3" spellcheck="false" placeholder="Paste a FEN, a PGN, or moves like 1. e4 e5 2. Nf3"></textarea>
      <div class="an-row"><button type="button" class="btn an-btn" id="anGo">Load</button><span class="small muted" id="anErr" role="alert"></span></div>
    </div>`;
  $('anFlip').onclick = () => { const p = pz.list[pz.idx]; if (!p) return; p.color = p.color === 'w' ? 'b' : 'w'; state.cg.set({ orientation: userColor(p) }); anSave(); };
  box.querySelectorAll('#anArrowSeg button').forEach((b) => b.addEventListener('click', () => {
    anArrowN = +b.dataset.n; try { localStorage.setItem('wsc-an-arrows', String(anArrowN)); } catch (e) { /* ignore */ }
    box.querySelectorAll('#anArrowSeg button').forEach((x) => x.classList.toggle('on', x === b));
    if (anLast && pz.line[pz.view] && anLast.fen === pz.line[pz.view].fen) anArrows(anLast.list, anLast.fen); else if (!anArrowN) setAuto([]);
  }));
  $('anReset').onclick = () => { try { localStorage.removeItem(AN_KEY); } catch (e) { /* ignore */ } openAnalysis({ start: new Chess().fen(), color: 'w' }); };
  $('anLoadBtn').onclick = () => { const open = $('anLoad').classList.toggle('hidden') === false; $('anLoadBtn').setAttribute('aria-expanded', String(open)); if (open) $('anText').focus(); };
  $('anGo').onclick = () => {
    const r = anParse($('anText').value);
    if (!r) { $('anErr').textContent = "That doesn't look like a FEN or PGN."; return; }
    openAnalysis(r);
  };
}
// FEN, full PGN (with headers / comments / a FEN tag) or bare moves
function anParse(text) {
  text = (text || '').trim(); if (!text) return null;
  if (/^[1-8pnbrqkPNBRQK/]+\s+[wb]\b/.test(text)) {
    try { const c = new Chess(text); return { start: c.fen(), ucis: [], color: c.turn() }; } catch (e) { return null; }
  }
  const c = new Chess();
  try { c.loadPgn(text); } catch (e) {
    try { c.loadPgn(text.replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ')); } catch (e2) { return null; }
  }
  const hist = c.history({ verbose: true });
  if (!hist.length) { const h = c.getHeaders ? c.getHeaders() : (c.header ? c.header() : {}); if (h && h.FEN) return { start: h.FEN, ucis: [] }; return null; }
  const start = hist[0].before;
  return { start, ucis: hist.map((m) => m.from + m.to + (m.promotion || '')), view: hist.length, color: new Chess(start).turn() };
}
// From a puzzle: carry the moves on the board over to the analysis board
function analyzeCurrent() {
  if (!pz.line || !pz.line.length) return openAnalysis();
  const p = pz.list[pz.idx];
  openAnalysis({ start: pz.line[0].fen, ucis: pz.line.slice(1).map((n) => n.uci), view: pz.view, color: p ? p.color : 'w' });
}
$('pzAnalyze').addEventListener('click', analyzeCurrent);

/* ---------- AI coach ---------- */
async function getSample() {
  try { if (window.claude && typeof window.claude.use === 'function') return await window.claude.use('sample'); } catch (e) { /* none */ }
  return null;
}
function coachSummary(r) {
  const hb = state.habits;
  return {
    habits: hb ? hb.insights.map((i) => i.text.title + ': ' + i.text.body) : [],
    player: state.user, games: r.games, record: r.record, avgAccuracy: Math.round(r.accuracy),
    blundersPerGame: +(r.counts.blunder / r.games).toFixed(1), mistakesPerGame: +(r.counts.mistake / r.games).toFixed(1),
    accuracyByPhase: Object.fromEntries(Object.entries(r.phase).map(([k, v]) => [k, v.avgAcc === null ? null : Math.round(v.avgAcc)])),
    mistakesUnderTimePressurePct: r.lowTime.of ? Math.round(r.lowTime.share * 100) : null,
    weaknesses: r.weaknesses.slice(0, 6).map((w) => ({
      pattern: w.info.label, times: w.count, games: w.games, avgWinChanceLost: Math.round(w.avgLoss),
      examples: w.examples.slice(0, 2).map(({ g, m }) => ({ fen: g.plies[m.i].before, played: m.san, best: m.bestSan, opponentReply: m.replySan, moveNumber: Math.floor(m.i / 2) + 1 })),
    })),
    openings: r.openings.slice(0, 8).map((o) => ({
      side: o.color === 'w' ? 'White' : 'Black', opening: o.family, mostCommonLine: o.topName, games: o.games,
      scorePct: Math.round(o.score * 100), avgWinChanceAfterMove10: Math.round(o.wpOut),
      earlySlips: o.slipGroups.slice(0, 2).map((s) => ({ afterMoves: lineToText(s.line), played: s.played, better: s.best, times: s.times })),
    })),
  };
}
const COACH_PLAN_PROMPT = `Write a personalized coaching plan for this player.
- Base every point on the data. Refer to their actual openings, moves and patterns.
- If "habits" has entries (patterns in when and how they play), weave the strongest into the plan (for example when to play, session limits).
- Sections, using markdown "## " headings: "What's costing you the most" (top 2-3 issues, why they happen, one concrete habit each), "Your openings" (their 2-3 most played openings: key ideas and the fix for their early slips), "This week's training" (a simple 7-day routine using puzzles from their own games, with minutes per day).
- Under 450 words. Short bullet points. No preamble.`;
const COACH_SUGGEST = ['What should I work on this week?', 'Why do I lose with Black?', 'Which opening should I drop?', 'Am I tilting after losses?', 'How do I stop hanging pieces?'];
const coach = { backend: null, report: null, plan: '', chat: [], busy: false, status: null };
const coachKey = () => 'wsc-coach:' + (accountActive() ? 'acct' : 'guest');
function coachLoad() { try { const o = JSON.parse(localStorage.getItem(coachKey()) || '{}'); coach.plan = o.plan || ''; coach.chat = Array.isArray(o.chat) ? o.chat.slice(-20) : []; } catch (e) { /* ignore */ } }
function coachSave() { try { localStorage.setItem(coachKey(), JSON.stringify({ plan: coach.plan, chat: coach.chat.slice(-20) })); } catch (e) { /* ignore */ } }
function coachError(e) {
  const c = e && e.code;
  if (c === 'daily_limit') return `You've used today's ${e.limit || ''} coach requests. More tomorrow.`;
  if (c === 'no_api_key') return "The coach isn't fully set up yet (the AI key is missing).";
  if (c === 'not_enabled') return "The coach isn't turned on for this account.";
  if (c === 'not_granted') return 'AI coaching was not allowed. You can still use every other tab.';
  return "Couldn't reach the coach right now. Try again in a minute.";
}
// One place to ask: the Claude preview (sample) or the account gateway
async function coachRun(mode, messages, onText) {
  const data = coachSummary(coach.report);
  if (coach.backend === 'sample') {
    const convo = messages.map((m) => `${m.role === 'user' ? 'PLAYER' : 'COACH'}: ${m.content}`).join('\n\n');
    const prompt = `You are an experienced, encouraging chess coach. Ground every claim in this engine-based analysis of the player's games (JSON). Never invent games or statistics.\n\nDATA:\n${JSON.stringify(data)}\n\n${mode === 'plan' ? COACH_PLAN_PROMPT : `Conversation so far:\n${convo}\n\nReply to the player's last message as their coach. Short, practical, bullet points.`}`;
    const sample = await getSample();
    const res = await sample(prompt, { modelTier: 'default', onText: ({ text }) => onText(text) });
    return res.text;
  }
  return coachAsk({ mode, data, messages }, onText);
}
async function renderCoach(r) {
  coach.report = r;
  const el = $('t-coach'), tabBtn = document.querySelector('#tabs button[data-t=coach]');
  if (el.dataset.built) return; // keep the conversation when the report refreshes
  if (!coach.backend) {
    if (await getSample()) coach.backend = 'sample';
    else if (accountActive() && coachPreview()) { coach.status = await coachStatus(); coach.backend = coach.status ? 'account' : 'shelved'; }
  }
  if (!coach.backend) { tabBtn.classList.add('hidden'); return; }
  if (coach.backend === 'shelved') { tabBtn.classList.remove('hidden'); renderCoachShelved(el); return; }
  tabBtn.classList.remove('hidden');
  el.dataset.built = '1';
  coachLoad();
  el.innerHTML = `<div class="card coachcard half">
      <div class="coach-head"><h2>AI coach</h2><span class="small muted" id="coachUse"></span></div>
      <p class="muted small">Your coach reads your analyzed games (weak spots, openings and habits) and writes advice for you.</p>
      <div class="actions"><button class="btn" id="coachGo">${coach.plan ? 'Rewrite my training plan' : 'Write my training plan'}</button></div>
      <div class="coach-out" id="coachOut">${coach.plan ? md(coach.plan) : ''}</div>
    </div>
    <div class="card coachcard half">
      <div class="coach-head"><h3>Ask your coach</h3><button type="button" class="linkbtn small" id="coachClear">Clear chat</button></div>
      <div class="coach-chat" id="coachChat"></div>
      <div class="coach-suggest" id="coachSuggest">${COACH_SUGGEST.map((q) => `<button type="button">${esc(q)}</button>`).join('')}</div>
      <form class="coach-form" id="coachForm"><textarea id="coachInput" rows="2" maxlength="1500" placeholder="Ask about your games…"></textarea><button class="btn" id="coachSend">Send</button></form>
    </div>`;
  renderCoachChat(); renderCoachUse();
  $('coachGo').addEventListener('click', coachWritePlan);
  $('coachForm').addEventListener('submit', (e) => { e.preventDefault(); coachSend($('coachInput').value); });
  $('coachInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); coachSend($('coachInput').value); } });
  $('coachSuggest').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => coachSend(b.textContent)));
  $('coachClear').addEventListener('click', () => { coach.chat = []; coachSave(); renderCoachChat(); });
}
// Only for accounts with the preview flag, until the coach gateway is set up
function renderCoachShelved(el) {
  el.innerHTML = `<div class="card coachcard shelved">
    <div class="coach-head"><h2>AI coach</h2><span class="pill">Shelved · only you can see this</span></div>
    <p>Built and ready to switch on. It isn't running yet, so it costs nothing.</p>
    <h3>What it will do</h3>
    <ul class="coach-list">
      <li><b>Write a training plan</b> from your analyzed games: what's costing you the most, fixes for your openings, and a 7-day routine using puzzles from your own games.</li>
      <li><b>Ask your coach</b>: chat about your own games ("Why do I lose with Black?"), grounded in your real stats.</li>
      <li>Only accounts you allow can use it, with a daily cap so costs can't run away.</li>
    </ul>
    <details class="coach-steps"><summary>How to switch it on (about 10 minutes)</summary>
      <ol>
        <li>At console.anthropic.com, add a little credit under Billing and create an API key. Keep it private.</li>
        <li>In Supabase: Edge Functions → Secrets → add <code>ANTHROPIC_API_KEY</code> with that key.</li>
        <li>Edge Functions → Deploy a new function → Via Editor. Name it <code>coach</code>, paste the code from <code>supabase/functions/coach/index.ts</code> in the GitHub project, and deploy (keep JWT verification on).</li>
        <li>SQL Editor: run <code>supabase/coach.sql</code> from the GitHub project, then add yourself:<br><code>insert into public.coach_access (user_id) select id from auth.users where email = 'YOUR-EMAIL';</code></li>
      </ol>
      <p class="small muted">After that, refresh and this tab turns into the real coach.</p>
    </details>
  </div>`;
}
function coachReset() {
  coach.backend = null; coach.status = null; coach.plan = ''; coach.chat = [];
  const el = $('t-coach'); delete el.dataset.built; el.innerHTML = '';
  document.querySelector('#tabs button[data-t=coach]').classList.add('hidden');
}
function renderCoachUse() {
  const s = coach.status; if (!s || !$('coachUse')) return;
  $('coachUse').textContent = `${Math.max(0, s.limit - s.used)} of ${s.limit} requests left today`;
}
function coachBusy(on) {
  coach.busy = on;
  ['coachGo', 'coachSend'].forEach((id) => { if ($(id)) $(id).disabled = on; });
}
async function coachWritePlan() {
  if (coach.busy) return;
  coachBusy(true);
  const out = $('coachOut'); const btn = $('coachGo');
  btn.textContent = 'Writing…'; out.innerHTML = '<p class="small muted">Reading your games…</p>';
  try {
    const text = await coachRun('plan', [{ role: 'user', content: COACH_PLAN_PROMPT }], (t) => { out.innerHTML = md(t); });
    coach.plan = text; coachSave(); out.innerHTML = md(text);
    if (coach.status) { coach.status.used++; renderCoachUse(); }
  } catch (e) { out.innerHTML = `<p class="err">${esc(coachError(e))}</p>` + (coach.plan ? md(coach.plan) : ''); }
  btn.textContent = coach.plan ? 'Rewrite my training plan' : 'Write my training plan';
  coachBusy(false);
}
function renderCoachChat(streaming) {
  const box = $('coachChat'); if (!box) return;
  const items = coach.chat.map((m) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`);
  if (streaming !== undefined) items.push(`<div class="msg assistant">${streaming ? md(streaming) : '<span class="typing"><i></i><i></i><i></i></span>'}</div>`);
  box.innerHTML = items.join('') || '<p class="small muted">Ask anything about your games, or tap a suggestion.</p>';
  box.scrollTop = box.scrollHeight;
  $('coachSuggest').classList.toggle('hidden', coach.chat.length > 0);
}
async function coachSend(q) {
  q = (q || '').trim(); if (!q || coach.busy) return;
  coachBusy(true);
  $('coachInput').value = '';
  coach.chat.push({ role: 'user', content: q });
  renderCoachChat('');
  // Give the coach the plan as earlier context, then the chat
  const history = (coach.plan ? [{ role: 'user', content: 'Write my training plan.' }, { role: 'assistant', content: coach.plan }] : []).concat(coach.chat);
  try {
    const text = await coachRun('chat', history, (t) => renderCoachChat(t));
    coach.chat.push({ role: 'assistant', content: text || '…' });
    if (coach.status) { coach.status.used++; renderCoachUse(); }
  } catch (e) {
    coach.chat.push({ role: 'assistant', content: coachError(e) });
  }
  coachSave(); renderCoachChat(); coachBusy(false);
  $('coachInput').focus();
}
function md(t) {
  const lines = esc(t).split('\n'); let html = ''; let inList = false;
  for (const raw of lines) {
    const l = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (/^#{1,3} /.test(l)) { if (inList) { html += '</ul>'; inList = false; } html += `<h3>${l.replace(/^#{1,3} /, '')}</h3>`; }
    else if (/^\s*[-*] /.test(l)) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${l.replace(/^\s*[-*] /, '')}</li>`; }
    else if (l.trim()) { if (inList) { html += '</ul>'; inList = false; } html += `<p>${l}</p>`; }
  }
  if (inList) html += '</ul>';
  return html;
}

loadPrefs();
renderSaved();
$('boardSettingsLink').addEventListener('click', (e) => { e.preventDefault(); openBoardSettings(); });
$('feedbackLink').addEventListener('click', (e) => { e.preventDefault(); openFeedback({ signedIn: accountActive() }); });
setTimeout(() => logGuest('open'), 6000); // a guest visit (does nothing when signed in)
initAccounts({ analyze: analyzeRows, rowsChanged, show, esc, loader, hideLoader, openBoardSettings, openFeedback: () => openFeedback({ signedIn: true }), openInbox, signedOut: () => { coachReset(); stopBackground(); bg.ctx = ''; bg.analysed = new Map(); state.report = null; show('report', false); show('progress', false); show('setup'); } });
