// "Send feedback": a small form that saves a note to the feedback table in Supabase.
import { sendFeedback } from './cloud.js?v=20261211230048';

let el = null, lastFocus = null;
const $ = (id) => document.getElementById(id);
const currentPage = () => {
  const tab = document.querySelector('#tabs button.on');
  if (tab && !document.getElementById('report').classList.contains('hidden')) return tab.dataset.t;
  return document.getElementById('acct') && !document.getElementById('acct').classList.contains('hidden') ? 'sign-in' : 'start';
};

export function openFeedback({ signedIn = false } = {}) {
  lastFocus = document.activeElement;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop fb-backdrop';
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) closeFeedback(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) closeFeedback(); });
  }
  el.innerHTML = `<form class="bs-panel fb-panel" role="dialog" aria-modal="true" aria-labelledby="fbTitle" id="fbForm">
      <div class="bs-head"><h2 id="fbTitle">Send feedback</h2><button type="button" class="btn ghost" id="fbClose" style="padding:7px 14px">Close</button></div>
      <p class="small muted" style="margin-top:0">Something confusing, broken, or a feature you'd love? It goes straight to the person building this.</p>
      <textarea id="fbMsg" rows="5" maxlength="2000" required placeholder="What's on your mind?"></textarea>
      ${signedIn ? '' : '<input id="fbContact" type="email" maxlength="200" placeholder="Your email, if you\'d like a reply (optional)">'}
      <div class="fb-foot"><span class="small muted" id="fbStatus"></span><button class="btn" id="fbSend">Send</button></div>
    </form>`;
  el.classList.remove('hidden');
  $('fbClose').addEventListener('click', closeFeedback);
  $('fbForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = $('fbMsg').value.trim();
    if (!message) return;
    $('fbSend').disabled = true; $('fbStatus').textContent = 'Sending…';
    try {
      await sendFeedback({ message, page: currentPage(), contact: $('fbContact') ? $('fbContact').value.trim() : null });
      el.querySelector('.bs-panel').innerHTML = `<div class="bs-head"><h2>Thanks!</h2><button type="button" class="btn ghost" id="fbClose2" style="padding:7px 14px">Close</button></div><p>Got it. Your note was sent.</p>`;
      $('fbClose2').addEventListener('click', closeFeedback); $('fbClose2').focus();
      setTimeout(() => { if (el && !el.classList.contains('hidden') && document.getElementById('fbClose2')) closeFeedback(); }, 2500);
    } catch (err) {
      console.warn('Feedback failed', err);
      $('fbSend').disabled = false;
      $('fbStatus').textContent = "Couldn't send right now. Please try again in a minute.";
    }
  });
  setTimeout(() => $('fbMsg').focus(), 30);
}
export function closeFeedback() {
  if (!el) return;
  el.classList.add('hidden');
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
