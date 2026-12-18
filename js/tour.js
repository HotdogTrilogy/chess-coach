// First visit: three quick tips that point at the tabs worth knowing. Shown once per device.
const KEY = 'wsc-tour-done';
const STEPS = [
  { tab: 'puzzles', title: 'Puzzles from your own mistakes', body: 'Every puzzle comes from a position where you went wrong in a real game. Your first five each day count as your Daily 5 and keep a streak going. Missed ones come back at the end of the list.' },
  { tab: 'habits', title: 'Your habits', body: 'When you play your worst: time of day, long sittings, right after a loss, and how you use your clock. Most chess apps never show you this.' },
  { tab: 'openings', title: 'Openings and drills', body: 'See where your openings go wrong, then drill the exact moves you keep getting wrong until they stick.' },
];
let el = null, i = 0, openTab = null;
const seen = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* ignore */ } };

function highlight(tab) {
  document.querySelectorAll('#tabs button.tour-glow').forEach((b) => b.classList.remove('tour-glow'));
  let b = document.querySelector(`#tabs button[data-t="${tab}"]`);
  if (b && getComputedStyle(b).display === 'none') b = document.querySelector('#tabs .tab-more'); // phone bottom bar: it lives under More
  if (b) { b.classList.add('tour-glow'); const bar = b.parentElement; if (bar && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); }
}
function render() {
  const s = STEPS[i];
  el.innerHTML = `<div class="tour-step">${i + 1} of ${STEPS.length}</div><h3>${s.title}</h3><p>${s.body}</p>
    <div class="tour-actions"><button type="button" class="linkbtn" data-a="skip">${i === STEPS.length - 1 ? '' : 'Skip'}</button>
    <span><button type="button" class="btn secondary" data-a="show">Show me</button> <button type="button" class="btn" data-a="next">${i === STEPS.length - 1 ? 'Got it' : 'Next'}</button></span></div>`;
  highlight(s.tab);
  el.querySelector('[data-a="skip"]').addEventListener('click', end);
  el.querySelector('[data-a="next"]').addEventListener('click', () => { if (i < STEPS.length - 1) { i++; render(); } else end(); });
  el.querySelector('[data-a="show"]').addEventListener('click', () => { const t = STEPS[i].tab; end(); if (openTab) openTab(t); });
}
function end() {
  markSeen();
  highlight('__none__');
  if (el) { el.remove(); el = null; }
}
// Call when the report is on screen. openTabFn(tabId) switches tabs.
export function maybeStartTour(openTabFn) {
  if (seen() || el || document.querySelector('.share-backdrop:not(.hidden)')) return;
  openTab = openTabFn; i = 0;
  el = document.createElement('div');
  el.className = 'tour-card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Quick tour');
  document.body.appendChild(el);
  render();
}
export function resetTour() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
