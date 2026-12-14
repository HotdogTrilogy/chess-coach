// "Send feedback": a small form that saves a note to the feedback table in Supabase.
import { sendFeedback, adminFeedback, feedbackDone } from './cloud.js?v=20261214125703';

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
      <p class="small muted" style="margin-top:0">Chess Coach is in beta and changes often. Something confusing, broken, or a feature you'd love? It goes straight to the person building this.</p>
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

// Feedback inbox (admin only)
const escH = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ibRows = [], ibView = 'open', ibChange = null;
export async function openInbox({ onChange } = {}) {
  lastFocus = document.activeElement; ibChange = onChange || null; ibView = 'open';
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop fb-backdrop';
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) closeFeedback(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) closeFeedback(); });
  }
  el.innerHTML = `<div class="bs-panel fb-panel inbox" role="dialog" aria-modal="true" aria-labelledby="ibTitle">
      <div class="bs-head"><h2 id="ibTitle">Feedback inbox</h2><button type="button" class="btn ghost" id="ibClose" style="padding:7px 14px">Close</button></div>
      <div class="seg ib-seg hidden" id="ibSeg"><button type="button" data-v="open" class="on">To do</button><button type="button" data-v="done">Done</button></div>
      <p class="err hidden" id="ibErr"></p>
      <div id="ibList"><p class="small muted">Loading…</p></div>
    </div>`;
  el.classList.remove('hidden');
  $('ibClose').addEventListener('click', closeFeedback); $('ibClose').focus();
  $('ibSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { ibView = b.dataset.v; renderInbox(); }));
  try {
    ibRows = await adminFeedback();
    $('ibSeg').classList.toggle('hidden', !ibRows.length);
    renderInbox();
  } catch (e) {
    console.warn(e);
    $('ibList').innerHTML = `<p class="err">Couldn't load feedback. ${e && /function|schema cache|PGRST202/i.test(e.message || e.code || '') ? 'The inbox isn\'t set up in the database yet.' : 'Try again in a minute.'}</p>`;
  }
}
const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l3 3 6-6.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function renderInbox() {
  const open = ibRows.filter((r) => !r.done), done = ibRows.filter((r) => r.done);
  const seg = $('ibSeg');
  seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === ibView); b.textContent = (b.dataset.v === 'open' ? 'To do' : 'Done') + ` (${b.dataset.v === 'open' ? open.length : done.length})`; });
  const rows = ibView === 'open' ? open : done;
  if (!ibRows.length) { $('ibList').innerHTML = '<p>No feedback yet.</p>'; return; }
  if (!rows.length) { $('ibList').innerHTML = `<p class="muted">${ibView === 'open' ? 'All caught up. Nothing left to check off.' : 'Nothing checked off yet.'}</p>`; return; }
  $('ibList').innerHTML = rows.map((r) => `<div class="ib-item ${r.done ? 'done' : ''}" data-id="${r.id}">
      <button type="button" class="ib-check" aria-pressed="${r.done ? 'true' : 'false'}" title="${r.done ? 'Move back to To do' : 'Check off'}" aria-label="${r.done ? 'Move back to To do' : 'Check off'}">${CHECK}</button>
      <div class="ib-body"><div class="ib-meta"><b>${escH(r.who || 'Guest (no email)')}</b><span>${escH(new Date(r.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}${r.page ? ' · ' + escH(r.page) : ''}</span></div>
      <p>${escH(r.message)}</p></div></div>`).join('');
  $('ibList').querySelectorAll('.ib-check').forEach((b) => b.addEventListener('click', () => toggleDone(+b.closest('.ib-item').dataset.id)));
}
async function toggleDone(id) {
  const r = ibRows.find((x) => x.id === id); if (!r) return;
  const item = $('ibList').querySelector(`.ib-item[data-id="${id}"]`);
  const was = !!r.done; r.done = !was;
  $('ibErr').classList.add('hidden');
  if (item) { item.classList.add('leaving', r.done ? 'done' : 'undone'); setTimeout(renderInbox, 260); } else renderInbox();
  try {
    await feedbackDone(id, r.done);
    if (ibChange) ibChange(ibRows.filter((x) => !x.done).length);
  } catch (e) {
    console.warn(e);
    r.done = was; renderInbox();
    const err = $('ibErr');
    err.textContent = /function|schema cache|PGRST202/i.test((e && (e.message || e.code)) || '') ? 'Checking notes off needs one more database step (feedback-done.sql).' : "Couldn't save that. Try again in a minute.";
    err.classList.remove('hidden');
  }
}
