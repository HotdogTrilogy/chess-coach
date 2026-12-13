// User activity (admin accounts only; the database checks the admin flag and returns nothing to anyone else)
import { adminActivity } from './cloud.js?v=20261212193846';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString();
let el = null, lastFocus = null, data = null, metric = 'active', sortKey = 'last_seen';

function ago(t) {
  if (!t) return '—';
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  if (s < 86400 * 30) return Math.round(s / 86400) + ' d ago';
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
const shortDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function closeActivity() {
  if (!el) return;
  el.classList.add('hidden');
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

export async function openActivity() {
  lastFocus = document.activeElement;
  if (!el) {
    el = document.createElement('div');
    el.className = 'bs-backdrop fb-backdrop';
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) closeActivity(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) closeActivity(); });
    let rz = null;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (el && !el.classList.contains('hidden') && data && $('actChart')) drawChart(); }, 150); });
  }
  el.innerHTML = `<div class="bs-panel fb-panel inbox act-panel" role="dialog" aria-modal="true" aria-labelledby="actTitle">
      <div class="bs-head"><h2 id="actTitle">User activity</h2><button type="button" class="btn ghost" id="actClose" style="padding:7px 14px">Close</button></div>
      <div id="actBody"><p class="small muted">Loading…</p></div>
    </div>`;
  el.classList.remove('hidden');
  $('actClose').addEventListener('click', closeActivity); $('actClose').focus();
  try {
    data = await adminActivity();
    if (!data) { $('actBody').innerHTML = '<p class="err">This account isn\'t marked as an admin.</p>'; return; }
    render();
  } catch (e) {
    console.warn(e);
    $('actBody').innerHTML = `<p class="err">Couldn't load activity. ${e && /function|schema cache|PGRST202/i.test((e.message || '') + (e.code || '')) ? 'Run <b>supabase/activity.sql</b> in Supabase first.' : 'Try again in a minute.'}</p>`;
  }
}

function render() {
  const t = data.totals || {};
  const tiles = [
    ['Users', fmt(t.users), t.new7 ? `+${fmt(t.new7)} this week` : 'none new this week'],
    ['Active today', fmt(t.active1), ''],
    ['Active this week', fmt(t.active7), t.users ? `${Math.min(100, Math.round((t.active7 / t.users) * 100))}% of users` : ''],
    ['Active this month', fmt(t.active30), ''],
    ['Puzzles this week', fmt(t.puzzles7), `${fmt(t.solved)} solved · ${fmt(t.missed)} missed all-time`],
    ['Games stored', fmt(t.games), `${fmt(t.feedback)} feedback notes`],
  ];
  $('actBody').innerHTML = `
    <div class="act-tiles">${tiles.map(([l, v, s]) => `<div class="act-tile"><span class="small muted">${l}</span><b>${v}</b>${s ? `<span class="small muted">${esc(s)}</span>` : ''}</div>`).join('')}</div>
    <div class="act-chart-head"><b>Last 30 days</b>
      <div class="seg small" id="actMetric" role="group" aria-label="What to chart">
        <button type="button" data-m="active">Active users</button><button type="button" data-m="puzzles">Puzzles</button><button type="button" data-m="signups">Sign-ups</button>
      </div></div>
    <div class="act-chart" id="actChart"></div>
    <p class="small muted act-note">Counts days when someone opened the app, tried puzzles or had games analyzed. Day-by-day open counts started today, so earlier days are based on puzzle and analysis activity.</p>
    <div class="act-users-head"><b>Users</b><span class="small muted">${fmt((data.users || []).length)} shown, most recent first</span></div>
    <div class="act-table-wrap"><table class="act-table">
      <thead><tr>
        <th data-k="email">Email</th><th data-k="joined">Joined</th><th data-k="last_seen">Last seen</th>
        <th data-k="days_active" class="num" title="Days active in the last 30">Days</th><th data-k="games" class="num">Games</th><th data-k="solved" class="num">Puzzles</th>
      </tr></thead><tbody id="actRows"></tbody></table></div>`;
  $('actMetric').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { metric = b.dataset.m; drawChart(); }));
  $('actBody').querySelectorAll('.act-table th').forEach((th) => th.addEventListener('click', () => { sortKey = th.dataset.k; drawRows(); }));
  drawChart(); drawRows();
}

function drawChart() {
  const days = data.daily || [];
  $('actMetric').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === metric));
  const label = { active: 'active users', puzzles: 'puzzles', signups: 'sign-ups' }[metric];
  const vals = days.map((d) => +d[metric] || 0);
  const max = Math.max(1, ...vals);
  const W = Math.max(280, Math.round($('actChart').clientWidth || 600)), H = 150, padL = 4, padB = 22, padT = 16, n = vals.length || 1, gap = 2;
  const bw = (W - padL * 2) / n;
  const y = (v) => H - padB - (v / max) * (H - padB - padT);
  const bars = vals.map((v, i) => {
    const x = padL + i * bw + gap / 2, h = Math.max(v ? 2 : 0, H - padB - y(v));
    const r = Math.min(3, (bw - gap) / 2, h);
    const top = H - padB - h;
    const path = h ? `M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - gap - r} Q${x + bw - gap},${top} ${x + bw - gap},${top + r} V${H - padB} Z` : '';
    return `<g class="act-bar" data-i="${i}"><rect x="${padL + i * bw}" y="${padT}" width="${bw}" height="${H - padT}" fill="transparent"/>${path ? `<path d="${path}"/>` : ''}</g>`;
  }).join('');
  const ticks = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i && days[v]);
  const xl = ticks.map((i) => `<text x="${padL + i * bw + bw / 2}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(shortDate(days[i].day))}</text>`).join('');
  $('actChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)} per day for the last 30 days, peak ${max}">
      <line class="act-grid" x1="${padL}" x2="${W - padL}" y1="${y(max)}" y2="${y(max)}"/><text class="act-max" x="${W - padL}" y="${y(max) - 4}" text-anchor="end">${fmt(max)}</text>
      <line class="act-axis" x1="${padL}" x2="${W - padL}" y1="${H - padB}" y2="${H - padB}"/>${bars}${xl}</svg>
    <div class="act-tip hidden" id="actTip"></div>`;
  const tip = $('actTip');
  $('actChart').querySelectorAll('.act-bar').forEach((g) => {
    const show = () => {
      const d = days[+g.dataset.i]; if (!d) return;
      tip.innerHTML = `<b>${esc(shortDate(d.day))}</b><span>${fmt(d[metric])} ${esc(label)}</span>`;
      tip.classList.remove('hidden');
      const box = $('actChart').getBoundingClientRect(), r = g.getBoundingClientRect();
      tip.style.left = Math.min(Math.max(r.left - box.left + r.width / 2, 50), box.width - 50) + 'px';
      $('actChart').querySelectorAll('.act-bar').forEach((x) => x.classList.toggle('hot', x === g));
    };
    g.addEventListener('mouseenter', show); g.addEventListener('click', show);
  });
  $('actChart').addEventListener('mouseleave', () => { tip.classList.add('hidden'); $('actChart').querySelectorAll('.act-bar').forEach((x) => x.classList.remove('hot')); });
}

function drawRows() {
  const rows = [...(data.users || [])];
  const k = sortKey;
  rows.sort((a, b) => (k === 'email' ? String(a.email || '').localeCompare(String(b.email || ''))
    : (k === 'joined' || k === 'last_seen') ? (new Date(b[k] || 0) - new Date(a[k] || 0)) : ((+b[k] || 0) - (+a[k] || 0))));
  $('actBody').querySelectorAll('.act-table th').forEach((th) => th.classList.toggle('on', th.dataset.k === k));
  $('actRows').innerHTML = rows.length ? rows.map((u) => `<tr>
      <td><div class="act-email">${esc(u.email || '—')}</div>${u.chesscom || u.lichess ? `<div class="small muted">${[u.chesscom ? 'Chess.com · ' + esc(u.chesscom) : '', u.lichess ? 'Lichess · ' + esc(u.lichess) : ''].filter(Boolean).join(' · ')}</div>` : ''}</td>
      <td>${esc(u.joined ? new Date(u.joined).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' }) : '—')}</td>
      <td>${esc(ago(u.last_seen))}</td>
      <td class="num">${fmt(u.days_active)}</td><td class="num">${fmt(u.games)}</td>
      <td class="num" title="${fmt(u.solved)} solved, ${fmt(u.missed)} missed">${fmt((+u.solved || 0) + (+u.missed || 0))}</td>
    </tr>`).join('') : '<tr><td colspan="6" class="muted">No users yet.</td></tr>';
}
