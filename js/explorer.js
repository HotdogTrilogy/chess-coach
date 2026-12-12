// Lichess Opening Explorer: how often each move is played and how it scores.
// Lichess requires a signed-in Lichess account for the explorer, so each person connects once
// ("Login with Lichess", OAuth with PKCE; no app registration or secret needed). The token stays on this device.
const TOKEN_KEY = 'wsc-lichess-token', PKCE_KEY = 'wsc-lichess-pkce', SRC_KEY = 'wsc-explorer-src';
const CLIENT_ID = 'chess-coach-hotdogtrilogy';
const cache = new Map();

const redirectUri = () => location.origin + location.pathname;
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomStr = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export function lichessToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
export const explorerConnected = () => !!lichessToken();
export function explorerSource() { try { return localStorage.getItem(SRC_KEY) === 'masters' ? 'masters' : 'lichess'; } catch (e) { return 'lichess'; } }
export function setExplorerSource(s) { try { localStorage.setItem(SRC_KEY, s); } catch (e) { /* ignore */ } }

export async function connectLichess() {
  const verifier = randomStr(48), state = randomStr(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, back: location.hash || '' })); } catch (e) { /* ignore */ }
  const q = new URLSearchParams({ response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirectUri(), code_challenge_method: 'S256', code_challenge: challenge, state });
  location.href = 'https://lichess.org/oauth?' + q.toString();
}

// Call once at start-up: finishes a Lichess sign-in if we just came back from lichess.org.
// Returns 'connected', 'denied', 'failed' or null (nothing to do).
export async function finishLichessLogin() {
  const url = new URL(location.href);
  const code = url.searchParams.get('code'), state = url.searchParams.get('state'), err = url.searchParams.get('error');
  if (!code && !err) return null;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null'); sessionStorage.removeItem(PKCE_KEY); } catch (e) { /* ignore */ }
  if (!saved) return null; // not ours
  ['code', 'state', 'error', 'error_description'].forEach((k) => url.searchParams.delete(k));
  history.replaceState(null, '', url.pathname + (url.search || '') + (saved.back || ''));
  if (err) return 'denied';
  if (state !== saved.state) return 'failed';
  try {
    const res = await fetch('https://lichess.org/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: redirectUri(), client_id: CLIENT_ID }),
    });
    const j = await res.json();
    if (!res.ok || !j.access_token) return 'failed';
    localStorage.setItem(TOKEN_KEY, j.access_token);
    return 'connected';
  } catch (e) { return 'failed'; }
}

export async function disconnectLichess() {
  const t = lichessToken();
  try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
  cache.clear();
  if (t) fetch('https://lichess.org/api/token', { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }).catch(() => {});
}

// Moves played from a position: { total, white, draws, black, moves: [{ san, uci, games, white, draws, black }] }
export async function explore(fen, source = explorerSource()) {
  const t = lichessToken(); if (!t) throw Object.assign(new Error('not connected'), { code: 'auth' });
  const k = source + '|' + fen;
  if (cache.has(k)) return cache.get(k);
  const q = new URLSearchParams({ fen, moves: '8', topGames: '0', recentGames: '0' });
  if (source === 'lichess') { q.set('speeds', 'blitz,rapid,classical'); q.set('ratings', '1400,1600,1800,2000,2200,2500'); }
  const res = await fetch(`https://explorer.lichess.ovh/${source}?${q}`, { headers: { Authorization: 'Bearer ' + t } });
  if (res.status === 401) { try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } throw Object.assign(new Error('token rejected'), { code: 'auth' }); }
  if (!res.ok) throw new Error('explorer ' + res.status);
  const j = await res.json();
  const out = {
    total: (j.white || 0) + (j.draws || 0) + (j.black || 0), white: j.white || 0, draws: j.draws || 0, black: j.black || 0,
    moves: (j.moves || []).map((m) => ({ san: m.san, uci: m.uci, games: m.white + m.draws + m.black, white: m.white, draws: m.draws, black: m.black })),
  };
  cache.set(k, out);
  return out;
}
