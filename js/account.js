// Account screens: create account, sign in, linked chess accounts, background downloads.
import { openActivity } from './activity.js?v=20261218134037';
import * as cloud from './cloud.js?v=20261218134037';
import { setRemote, importRemote, uploadLocal } from './evalcache.js?v=20261218134037';
import { adoptRemote, setRemoteSave } from './board.js?v=20261218134037';
import { useAccount as usePzAccount, useGuest as usePzGuest } from './pzprogress.js?v=20261218134037';
import { useDailyAccount, useDailyGuest } from './daily.js?v=20261218134037';
import { useRatingAccount, useRatingGuest } from './prating.js?v=20261218134037';
import { setRepRemote } from './rep.js?v=20261218134037';
import { canInstall, installApp } from './install.js?v=20261218134037';

const $ = (id) => document.getElementById(id);
let H = null;          // hooks from app.js: { analyze(rows, names), rowsChanged(rows), show, esc }
let user = null, profile = null, lib = null;
let mode = 'create';   // signed-out tab

export function accountActive() { return !!(user && profile && lib); }
// Accounts flagged for the AI coach preview (set in Supabase: user metadata coach_preview = true)
export function coachPreview() { return !!(user && user.user_metadata && user.user_metadata.coach_preview); }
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
  $('acctBtn').addEventListener('click', (e) => { e.stopPropagation(); $('acctMenu').classList.contains('hidden') ? openMenu() : closeMenu(); });
  cloud.onAuth((event) => { if (event === 'PASSWORD_RECOVERY') renderRecovery(); });
  const u = await cloud.currentUser();
  if (u) { H.loader('Signing you in…'); await enter(u, false); } else { renderSignedOut(); H.hideLoader(); }
}

/* ---------- signed out ---------- */
function renderSignedOut(msg = '') {
  document.body.classList.remove('signed-in');
  delete $('acct').dataset.form; H.show('acct'); hideTopbarAccount();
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
      ${create ? '<p class="small muted" style="margin:8px 0 0;text-align:center">What gets saved and how to delete it: <a href="privacy.html">Privacy</a></p>' : ''}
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
  // pick up account flags changed in Supabase since this sign-in (e.g. the AI coach preview)
  try { const fu = await Promise.race([cloud.refreshedUser(), new Promise((r) => setTimeout(() => r(null), 2500))]); if (fu && fu.id === u.id) user = u = fu; } catch (e) { /* keep the saved copy */ }
  // Board look follows the account across devices
  if (u.user_metadata && u.user_metadata.board) adoptRemote(u.user_metadata.board);
  setRepRemote((e) => cloud.saveRepEdits(e), u.user_metadata && u.user_metadata.rep);
  setRemoteSave((p) => cloud.saveBoardPrefs(p));
  useDailyAccount(u.id, u.user_metadata && u.user_metadata.daily, (st) => cloud.saveDaily(st));
  useRatingAccount(u.id, u.user_metadata && u.user_metadata.prating, (st) => cloud.savePRating(st));
  usePzAccount(u.id, { push: (rows) => cloud.pushPuzzleProgress(u.id, rows), pull: () => cloud.pullPuzzleProgress(u.id) });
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
  statusNote = '';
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
    if (!openLogged) { openLogged = true; cloud.logActivity('open'); }
    // Older games download in the background while you use the app
    lib.runBackfill().then(() => renderCard(), (e) => console.warn(e));
    lib.startPolling(3);
    // Show the report right away: saved analysis loads instantly, only new games use the engine
    await analyzeAccount(fresh);
  } catch (e) {
    console.error(e);
    pill('');
    H.hideLoader();
    renderCard(`Couldn't load your games. ${friendly(e)}`);
  }
}

// Signed in: the top bar shows the account button + one status line; the big card is only for forms
const ICON_REFRESH = '<svg viewBox="0 0 16 16"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_INSTALL = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7M5 6.8 8 9.8l3-3M3 11.5v2h10v-2"/></svg>';
const ICON_FEEDBACK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>';
let openLogged = false;
const ICON_ACTIVITY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5h11"/><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5"/></svg>';
const ICON_INBOX = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2.5 9.5l1.5-6h8l1.5 6v3.5h-11z"/><path d="M2.5 9.5h3l1 1.5h3l1-1.5h3"/></svg>';
const ICON_LINK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1"/></svg>';
const ICON_BOARD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="12" height="12" rx="2"/><path d="M2 8h12M8 2v12" /><rect x="2" y="2" width="6" height="6" fill="currentColor" stroke="none" opacity=".35"/><rect x="8" y="8" width="6" height="6" fill="currentColor" stroke="none" opacity=".35"/></svg>';
const ICON_OUT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H6M10.5 11l3-3-3-3M13.5 8H6"/></svg>';
let statusNote = '', refreshing = false, agoTimer = null;
function ago(t) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); return `${h} hr${h > 1 ? 's' : ''} ago`;
}
function renderCard(note = null) {
  if (!user) return;
  if (note !== null) statusNote = note;
  const rows = lib ? lib.rows : [];
  const by = (p) => rows.filter((r) => r.platform === p).length;
  const backfilling = lib && Object.values(lib.backfill).some(Boolean);
  // top bar
  H.show('acctWrap');
  $('acctInitial').textContent = (user.email || '?')[0].toUpperCase();
  $('acctName').textContent = (user.email || '').split('@')[0];
  $('acctMenu').innerHTML = `
    <div class="who"><b>${esc(user.email)}</b>
      ${profile.chesscom ? `<span>Chess.com · ${esc(profile.chesscom)} (${by('chesscom').toLocaleString()} games)</span>` : ''}
      ${profile.lichess ? `<span>Lichess · ${esc(profile.lichess)} (${by('lichess').toLocaleString()} games)</span>` : ''}
    </div>
    <button type="button" role="menuitem" id="mBoard">${ICON_BOARD}Board and pieces</button>
    <button type="button" role="menuitem" id="mLinks">${ICON_LINK}Linked accounts</button>
    <button type="button" role="menuitem" id="mInstall" hidden>${ICON_INSTALL}Install app</button>
    <button type="button" role="menuitem" id="mFeedback">${ICON_FEEDBACK}Send feedback</button>
    ${user.app_metadata && user.app_metadata.admin ? `<button type="button" role="menuitem" id="mInbox">${ICON_INBOX}Feedback inbox<span class="menu-count hidden" id="mInboxCount"></span></button><button type="button" role="menuitem" id="mActivity">${ICON_ACTIVITY}User activity</button>` : ''}
    <button type="button" role="menuitem" id="mOut">${ICON_OUT}Sign out</button>`;
  $('mLinks').onclick = () => { closeMenu(); renderLinkForm(false); };
  $('mBoard').onclick = () => { closeMenu(); H.openBoardSettings(); };
  $('mFeedback').onclick = () => { closeMenu(); H.openFeedback(); };
  $('mInstall').onclick = () => { closeMenu(); installApp(); };
  if ($('mInbox')) $('mInbox').onclick = () => { closeMenu(); H.openInbox({ onChange: setInboxBadge }); };
  if ($('mActivity')) $('mActivity').onclick = () => { closeMenu(); openActivity(); };
  startInboxBadge();
  $('mOut').onclick = () => { closeMenu(); signOutFlow(); };
  // status line
  const st = $('acctStatus');
  H.show('acctStatus');
  const text = statusNote || `${rows.length.toLocaleString()} games · ${backfilling ? 'downloading your history' : lib && lib.lastSync ? 'synced ' + ago(lib.lastSync) : 'syncing'}`;
  st.innerHTML = `<span>${esc(text)}</span><button type="button" class="iconbtn" id="aAnalyze" aria-label="Check for new games and refresh analysis" title="Check for new games">${ICON_REFRESH}</button>`;
  if (refreshing) st.querySelector('svg').classList.add('spin');
  $('aAnalyze').onclick = () => analyzeAccount();
  // the big card is hidden unless a form needs it
  if (!$('acct').dataset.form) H.show('acct', false);
  clearInterval(agoTimer); agoTimer = setInterval(() => { if (user && !statusNote) renderCard(); }, 30000);
}
function openMenu() { const mi = $('mInstall'); if (mi) mi.hidden = !canInstall(); H.show('acctMenu'); $('acctBtn').setAttribute('aria-expanded', 'true'); const b = $('acctMenu').querySelector('button'); if (b) b.focus(); }
function closeMenu() { H.show('acctMenu', false); $('acctBtn').setAttribute('aria-expanded', 'false'); }
document.addEventListener('click', (e) => { const w = $('acctWrap'); if (w && !w.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
// Admin accounts: a badge with the number of feedback notes still to check off
let inboxTimer = null, inboxN = 0;
function setInboxBadge(n) {
  inboxN = n || 0;
  let b = $('acctBadge');
  if (!b) { b = document.createElement('span'); b.id = 'acctBadge'; b.className = 'acct-badge hidden'; $('acctInitial').appendChild(b); }
  b.textContent = inboxN > 99 ? '99+' : String(inboxN);
  b.classList.toggle('hidden', !inboxN);
  $('acctBtn').setAttribute('aria-label', inboxN ? `Account menu, ${inboxN} feedback note${inboxN === 1 ? '' : 's'} to check` : 'Account menu');
  const m = $('mInboxCount'); if (m) { m.textContent = String(inboxN); m.classList.toggle('hidden', !inboxN); }
  try { if (navigator.setAppBadge) (inboxN ? navigator.setAppBadge(inboxN) : navigator.clearAppBadge()).catch(() => {}); } catch (e) { /* not supported */ }
}
async function refreshInboxBadge() {
  if (!user || !(user.app_metadata && user.app_metadata.admin) || document.hidden) return;
  try { setInboxBadge(await cloud.feedbackOpenCount()); } catch (e) { /* try again later */ }
}
function startInboxBadge() {
  if (!(user && user.app_metadata && user.app_metadata.admin)) return;
  refreshInboxBadge();
  if (inboxTimer) return;
  inboxTimer = setInterval(refreshInboxBadge, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshInboxBadge(); });
}
function stopInboxBadge() { clearInterval(inboxTimer); inboxTimer = null; setInboxBadge(0); }
function hideTopbarAccount() { H.show('acctWrap', false); H.show('acctStatus', false); closeMenu(); clearInterval(agoTimer); }
async function signOutFlow() {
  stopInboxBadge(); setRepRemote(null);
  if (lib) lib.stop(); lib = null; pill(''); setRemote(null); setRemoteSave(null); usePzGuest(); useDailyGuest(); useRatingGuest(); H.signedOut();
  await cloud.signOut(); user = profile = null; mode = 'signin';
  hideTopbarAccount(); renderSignedOut();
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
    uploadLocal(); // anything finished on this device that never reached the account
  } catch (e) { console.warn('Could not sync saved analysis', e); }
  pill('');
}

export async function analyzeAccount(skipCheck = false) {
  if (!lib) return;
  if (refreshing) return;
  refreshing = true; renderCard();
  try {
    if (!skipCheck) { try { await lib.checkNew(); } catch (e) { /* use what we have */ } }
    await H.analyze(lib.rows, names());
  } finally { refreshing = false; renderCard(); }
}

function renderLinkForm(required) {
  $('acct').dataset.form = '1';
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
  if ($('lCancel')) $('lCancel').addEventListener('click', () => { delete $('acct').dataset.form; renderCard(); });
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
      delete $('acct').dataset.form;
      await enter(user, !lib || !lib.rows.length);
    } catch (e) { $('lSave').disabled = false; $('lSave').textContent = 'Save'; err(friendly(e)); }
  });
  if ($('lDel')) {
    let armed = false;
    $('lDel').addEventListener('click', async () => {
      if (!armed) { armed = true; $('lDel').textContent = 'Tap again to permanently delete'; return; }
      try { if (lib) lib.stop(); lib = null; pill(''); H.signedOut(); await cloud.deleteAccount(user.id); user = profile = null; mode = 'create'; delete $('acct').dataset.form; renderSignedOut('Your account and saved games were deleted.'); }
      catch (e) { err(friendly(e)); }
    });
  }
}
