// Account screens: create account, sign in, linked chess accounts, background downloads.
import * as cloud from './cloud.js?v=20261211170437';
import { setRemote, importRemote, uploadLocal } from './evalcache.js?v=20261211170437';

const $ = (id) => document.getElementById(id);
let H = null;          // hooks from app.js: { analyze(rows, names), rowsChanged(rows), show, esc }
let user = null, profile = null, lib = null;
let mode = 'create';   // signed-out tab

export function accountActive() { return !!(user && profile && lib); }
const esc = (s) => H.esc(s);
const names = () => [profile?.chesscom, profile?.lichess].filter(Boolean);
const siteName = (p) => (p === 'lichess' ? 'Lichess' : 'Chess.com');

function pill(text) { const el = $('syncPill'); el.textContent = text || ''; el.classList.toggle('hidden', !text); }
let toastTimer;
function toast(text) { const el = $('toast'); el.textContent = text; el.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 4000); }
function friendly(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/invalid login credentials/i.test(m)) return 'That email and password don\'t match. Try again or reset your password.';
  if (/already registered|already been registered|user already exists/i.test(m)) return 'There\'s already an account with that email. Sign in instead.';
  if (/password should be at least|weak/i.test(m)) return 'Choose a longer password (at least 8 characters).';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
  return m;
}

export async function initAccounts(hooks) {
  H = hooks;
  const c = await cloud.client();
  if (!c) { H.hideLoader(); return; } // accounts not set up, or not reachable from this page (e.g. inside Claude): guest mode only
  H.show('acct'); H.show('guestTitle');
  document.body.classList.add('acct-on');
  try { if (localStorage.getItem('wsc-guest')) document.body.classList.add('guest'); } catch (e) { /* ignore */ }
  $('backToAcct').addEventListener('click', () => setGuest(false));
  cloud.onAuth((event) => { if (event === 'PASSWORD_RECOVERY') renderRecovery(); });
  const u = await cloud.currentUser();
  if (u) { H.loader('Signing you in…'); await enter(u, false); } else { renderSignedOut(); H.hideLoader(); }
}

/* ---------- signed out ---------- */
function renderSignedOut(msg = '') {
  document.body.classList.remove('signed-in');
  const create = mode === 'create';
  const el = $('acct');
  el.innerHTML = `
    <div class="acct-tabs"><button data-m="create" class="${create ? 'on' : ''}">Create account</button><button data-m="signin" class="${create ? '' : 'on'}">Sign in</button></div>
    <form id="acctForm" autocomplete="on">
      <label for="aEmail">Email</label>
      <input type="text" id="aEmail" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" required>
      <label for="aPass">Password ${create ? '<span class="hint">(8+ characters)</span>' : ''}</label>
      <input type="password" id="aPass" autocomplete="${create ? 'new-password' : 'current-password'}" required>
      ${create ? `
      <label>Your usernames <span class="hint">(at least one)</span></label>
      <div class="row row2">
        <input type="text" id="aCc" autocapitalize="none" spellcheck="false" placeholder="Chess.com" aria-label="Chess.com username">
        <input type="text" id="aLi" autocapitalize="none" spellcheck="false" placeholder="Lichess" aria-label="Lichess username">
      </div>` : `
      <p class="small" style="margin:8px 0 0"><button type="button" class="linkbtn" id="aForgot">Forgot your password?</button></p>`}
      <button class="btn wide" type="submit" id="aGo">${create ? 'Create account' : 'Sign in'}</button>
    </form>
    <p class="err ${msg ? '' : 'hidden'}" id="aErr">${esc(msg)}</p>
    <div class="or">or</div>
    <button type="button" class="btn ghost" style="width:100%" id="aGuest">Continue without an account</button>`;
  el.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; renderSignedOut(); }));
  if ($('aForgot')) $('aForgot').addEventListener('click', forgot);
  $('acctForm').addEventListener('submit', (e) => { e.preventDefault(); create ? createAccount() : signInFlow(); });
  $('aGuest').addEventListener('click', () => setGuest(true));
}
function setGuestSilently() { document.body.classList.remove('guest'); try { localStorage.removeItem('wsc-guest'); } catch (e) { /* ignore */ } }
function setGuest(on) {
  document.body.classList.toggle('guest', on);
  try { localStorage.setItem('wsc-guest', on ? '1' : ''); } catch (e) { /* ignore */ }
  window.scrollTo({ top: 0 });
}
function err(msg) { const e = $('aErr'); if (e) { e.textContent = msg; e.classList.toggle('hidden', !msg); } }
function busy(on, label) { const b = $('aGo'); if (b) { b.disabled = on; if (label) b.textContent = label; } }

async function checkUsername(platform, name) {
  const url = platform === 'lichess' ? `https://lichess.org/api/user/${encodeURIComponent(name)}` : `https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}`;
  try {
    const r = await fetch(url);
    if (r.status === 404) return false;
    if (!r.ok) return true; // can't tell; let it through
    const j = await r.json();
    if (platform === 'lichess' && j.disabled) return false;
    return true;
  } catch (e) { return true; }
}

async function createAccount() {
  const email = $('aEmail').value.trim(), pass = $('aPass').value;
  const cc = $('aCc').value.trim(), li = $('aLi').value.trim();
  err('');
  if (!email || !pass) return err('Enter an email and a password.');
  if (pass.length < 8) return err('Choose a password with at least 8 characters.');
  if (!cc && !li) return err('Add your Chess.com or Lichess username, or both.');
  busy(true, 'Checking your usernames…');
  for (const [p, n] of [['chesscom', cc], ['lichess', li]]) {
    if (n && !(await checkUsername(p, n))) { busy(false, 'Create account'); return err(`Couldn't find "${n}" on ${siteName(p)}. Check the spelling.`); }
  }
  try {
    busy(true, 'Creating your account…');
    const u = await cloud.signUp(email, pass);
    await cloud.saveProfile(u.id, cc, li);
    await enter(u, true);
  } catch (e) { busy(false, 'Create account'); err(friendly(e)); }
}
async function signInFlow() {
  const email = $('aEmail').value.trim(), pass = $('aPass').value;
  err('');
  if (!email || !pass) return err('Enter your email and password.');
  busy(true, 'Signing in…');
  try { const u = await cloud.signIn(email, pass); await enter(u, false); }
  catch (e) { busy(false, 'Sign in'); err(friendly(e)); }
}
async function forgot() {
  const email = $('aEmail').value.trim();
  if (!email) return err('Type your email above first, then tap "Forgot your password?" again.');
  try { await cloud.sendReset(email); err(''); $('aErr').classList.remove('hidden'); $('aErr').innerHTML = '<span class="ok-msg">Check your email for a link to reset your password.</span>'; }
  catch (e) { err(friendly(e)); }
}
function renderRecovery() {
  H.show('acct');
  $('acct').innerHTML = `<h2>Set a new password</h2>
    <label for="rPass">New password</label><input type="password" id="rPass" autocomplete="new-password">
    <button class="btn wide" id="rGo">Save new password</button><p class="err hidden" id="aErr"></p>`;
  $('rGo').addEventListener('click', async () => {
    const p = $('rPass').value;
    if (p.length < 8) return err('Choose a password with at least 8 characters.');
    try { await cloud.setPassword(p); const u = await cloud.currentUser(); if (u) await enter(u, false); }
    catch (e) { err(friendly(e)); }
  });
}

/* ---------- signed in ---------- */
async function enter(u, fresh) {
  user = u;
  setGuestSilently();
  profile = await cloud.getProfile(u.id);
  if (!profile || (!profile.chesscom && !profile.lichess)) { H.hideLoader(); renderLinkForm(true); return; }
  document.body.classList.add('signed-in');
  if (lib) lib.stop();
  lib = new cloud.GameLibrary(user, profile, {
    onChange: (rows) => { renderCard(); H.rowsChanged(rows); },
    onStatus: pill,
    onNewGames: (rows) => {
      const r = rows[0];
      toast(rows.length === 1 ? `+1 game · ${r.score === 1 ? 'Win' : r.score === 0 ? 'Loss' : 'Draw'} vs ${r.opp_name || '?'}` : `+${rows.length} new games`);
    },
  });
  renderCard('Loading your saved games…');
  try {
    H.loader('Loading your games…');
    await lib.load();
    renderCard();
    H.loader('Loading your analysis…');
    await syncAnalyses();
    H.loader(lib.rows.length ? 'Checking for new games…' : 'Downloading your latest games…');
    await lib.firstDownload();      // only does work for a site that hasn't been downloaded yet
    renderCard();
    cloud.touch(user.id);
    // Older games download in the background while you use the app
    lib.runBackfill().then(() => renderCard(), (e) => console.warn(e));
    lib.startPolling(3);
    // Show the report right away: saved analysis loads instantly, only new games use the engine
    await analyzeAccount(fresh);
  } catch (e) {
    console.error(e);
    pill('');
    H.hideLoader();
    renderCard(`Couldn't load your games: ${friendly(e)}`);
  }
}

function renderCard(note = '') {
  if (!user) return;
  const rows = lib ? lib.rows : [];
  const by = (p) => rows.filter((r) => r.platform === p).length;
  const backfilling = lib && Object.values(lib.backfill).some(Boolean);
  const newest = rows[0] && (rows[0].ended_at || rows[0].started_at);
  $('acct').innerHTML = `
    <h2>Welcome back</h2>
    <div class="acct-meta">
      <span>${esc(user.email)}</span>
      ${profile.chesscom ? `<span>Chess.com: <b>${esc(profile.chesscom)}</b> (${by('chesscom').toLocaleString()} games)</span>` : ''}
      ${profile.lichess ? `<span>Lichess: <b>${esc(profile.lichess)}</b> (${by('lichess').toLocaleString()} games)</span>` : ''}
    </div>
    <p class="small muted">${backfilling ? 'Still downloading your older games in the background. You can use the app meanwhile.' : rows.length ? 'Your games are saved and check for new ones every few minutes while the app is open.' : ''}${newest ? ` Latest game: ${new Date(newest).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : ''}</p>
    ${note ? `<p class="small">${esc(note)}</p>` : ''}
    <div class="actions">
      <button class="btn" id="aAnalyze">Refresh analysis</button>
      <button class="btn ghost" id="aEdit">Linked accounts</button>
      <button class="btn ghost" id="aOut">Sign out</button>
    </div>`;
  $('aAnalyze').addEventListener('click', () => analyzeAccount());
  $('aEdit').addEventListener('click', () => renderLinkForm(false));
  $('aOut').addEventListener('click', async () => { if (lib) lib.stop(); lib = null; pill(''); setRemote(null); H.signedOut(); await cloud.signOut(); user = profile = null; mode = 'signin'; renderSignedOut(); });
}

// Bring down analysis other devices finished; send up analysis only this device has
async function syncAnalyses() {
  const key = 'wsc-evals-pulled:' + user.id;
  let since = ''; try { since = localStorage.getItem(key) || ''; } catch (e) { /* ignore */ }
  setRemote({ push: (items) => cloud.pushAnalyses(user.id, items) });
  try {
    if (!since) pill('Loading your saved analysis');
    const { rows, latest } = await cloud.pullAnalyses(user.id, since);
    await importRemote(rows);
    try { localStorage.setItem(key, latest); } catch (e) { /* ignore */ }
    if (!since) uploadLocal(new Set(lib.rows.map((r) => r.game_id)));
  } catch (e) { console.warn('Could not sync saved analysis', e); }
  pill('');
}

export async function analyzeAccount(skipCheck = false) {
  if (!lib) return;
  const label = (t, off) => { const b = $('aAnalyze'); if (b) { b.disabled = !!off; b.textContent = t; } };
  label('Checking for new games…', true);
  if (!skipCheck) { try { await lib.checkNew(); } catch (e) { /* use what we have */ } }
  label('Analyzing…', true);
  try { await H.analyze(lib.rows, names()); } finally { label('Refresh analysis'); }
}

function renderLinkForm(required) {
  H.show('acct');
  document.body.classList.toggle('signed-in', !required);
  $('acct').innerHTML = `
    <h2>${required ? 'Link your chess accounts' : 'Linked accounts'}</h2>
    <p class="small muted">Changing a username replaces that site's saved games with the new account's games.</p>
    <div class="row row2">
      <div><label for="lCc">Chess.com username</label><input type="text" id="lCc" autocapitalize="none" spellcheck="false" value="${esc(profile?.chesscom || '')}"></div>
      <div><label for="lLi">Lichess username</label><input type="text" id="lLi" autocapitalize="none" spellcheck="false" value="${esc(profile?.lichess || '')}"></div>
    </div>
    <div class="actions">
      <button class="btn" id="lSave">Save</button>
      ${required ? '' : '<button class="btn ghost" id="lCancel">Cancel</button>'}
    </div>
    <p class="err hidden" id="aErr"></p>
    ${required ? '' : `<details style="margin-top:16px"><summary class="small muted">Delete my account</summary>
      <p class="small">This permanently deletes your account and every saved game. Your Chess.com and Lichess accounts are not affected.</p>
      <button class="btn ghost" id="lDel">Delete my account</button></details>`}`;
  if ($('lCancel')) $('lCancel').addEventListener('click', () => renderCard());
  $('lSave').addEventListener('click', async () => {
    const cc = $('lCc').value.trim(), li = $('lLi').value.trim();
    if (!cc && !li) return err('Add at least one username.');
    for (const [p, n] of [['chesscom', cc], ['lichess', li]]) if (n && !(await checkUsername(p, n))) return err(`Couldn't find "${n}" on ${siteName(p)}.`);
    $('lSave').disabled = true; $('lSave').textContent = 'Saving…';
    try {
      for (const [p, n] of [['chesscom', cc], ['lichess', li]]) {
        const old = profile?.[p] || '';
        if (old && old.toLowerCase() !== n.toLowerCase()) await cloud.unlink(user.id, p);
      }
      await cloud.saveProfile(user.id, cc, li);
      await enter(user, !lib || !lib.rows.length);
    } catch (e) { $('lSave').disabled = false; $('lSave').textContent = 'Save'; err(friendly(e)); }
  });
  if ($('lDel')) {
    let armed = false;
    $('lDel').addEventListener('click', async () => {
      if (!armed) { armed = true; $('lDel').textContent = 'Tap again to permanently delete'; return; }
      try { if (lib) lib.stop(); lib = null; pill(''); H.signedOut(); await cloud.deleteAccount(user.id); user = profile = null; mode = 'create'; renderSignedOut('Your account and saved games were deleted.'); }
      catch (e) { err(friendly(e)); }
    });
  }
}
