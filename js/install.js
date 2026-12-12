// Installable app: registers the service worker and shows a small "Install app" button
// where the browser supports installing (Chrome, Edge, Android) or explains how on iPhone/iPad.
const DISMISS_KEY = 'wsc-install-dismissed';
let deferred = null;

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const dismissed = () => { try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 30 * 864e5; } catch { return false; } };

export function initInstall() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; render(); });
  addEventListener('appinstalled', () => { deferred = null; render(); });
  render();
}

export function canInstall() { return !standalone() && (!!deferred || isIOS()); }

export async function installApp() {
  if (deferred) {
    const d = deferred; deferred = null;
    d.prompt();
    try { await d.userChoice; } catch {}
    render();
    return;
  }
  if (isIOS()) showIOSHelp();
}

function render() {
  const wrap = document.getElementById('installWrap');
  if (!wrap) return;
  wrap.classList.toggle('hidden', !canInstall() || dismissed());
}

function showIOSHelp() {
  document.getElementById('iosInstall')?.remove();
  const share = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v10M6.5 5.5 10 2l3.5 3.5M5 9H4v9h12V9h-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const el = document.createElement('div');
  el.id = 'iosInstall';
  el.className = 'ios-install';
  el.innerHTML = `<div class="ios-card" role="dialog" aria-label="Install Chess Coach">
    <h3>Add Chess Coach to your Home Screen</h3>
    <ol>
      <li>Tap the <b>Share</b> button ${share} in Safari's toolbar.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
      <li>Tap <b>Add</b>. Chess Coach opens full screen, like an app.</li>
    </ol>
    <p class="muted">Don't see Add to Home Screen? Open this page in Safari and try again.</p>
    <button type="button" class="btn">Got it</button>
  </div>`;
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('button')) el.remove(); });
  document.body.appendChild(el);
}

export function wireInstallButton() {
  document.getElementById('installBtn')?.addEventListener('click', installApp);
  document.getElementById('installX')?.addEventListener('click', () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
    render();
  });
  render();
}
