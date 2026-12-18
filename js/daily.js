// Daily 5: the first five puzzles you finish from Up next each day, and a streak for doing five a day.
// Kept in this browser and, when signed in, on the account (user metadata "daily") so every device shares it.

const blank = () => ({ date: '', keys: [], done: [], streak: 0, best: 0, lastDone: '' });
let st = blank(), storeKey = 'wsc-daily', remoteSave = null, saveTimer = null;
const listeners = new Set();

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => ymd(new Date());
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); };

export function onDailyChange(fn) { listeners.add(fn); }
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } });

function loadLocal() { try { st = { ...blank(), ...JSON.parse(localStorage.getItem(storeKey) || '{}') }; } catch (e) { st = blank(); } }
function save() {
  try { localStorage.setItem(storeKey, JSON.stringify(st)); } catch (e) { /* ignore */ }
  if (remoteSave) { clearTimeout(saveTimer); saveTimer = setTimeout(() => remoteSave({ ...st }).catch((e) => console.warn('Could not save Daily 5', e)), 1200); }
  emit();
}
loadLocal();

// Signed in: use the account's copy (whichever is further along wins)
export function useDailyAccount(userId, remote, save) {
  storeKey = 'wsc-daily:' + userId; loadLocal();
  if (remote && typeof remote === 'object') {
    const r = { ...blank(), ...remote };
    const score = (x) => (x.date || '') + String(x.done.length).padStart(2, '0') + (x.lastDone || '');
    if (score(r) > score(st)) st = r;
    st.streak = Math.max(st.streak, r.lastDone === st.lastDone ? r.streak : 0);
    st.best = Math.max(st.best || 0, r.best || 0);
  }
  remoteSave = save;
  save && save({ ...st }).catch(() => {});
  try { localStorage.setItem(storeKey, JSON.stringify(st)); } catch (e) { /* ignore */ }
  emit();
}
export function useDailyGuest() { remoteSave = null; storeKey = 'wsc-daily'; loadLocal(); emit(); }

export const GOAL = 5;
// A puzzle from Up next was finished (solved or not). The first five of the day count. Returns { completed } when that made five.
export function markDone(key) {
  const t = today();
  if (st.date !== t) { st.date = t; st.keys = []; st.done = []; }
  if (st.done.includes(key) || st.done.length >= GOAL) return { completed: false };
  st.done.push(key); st.keys = st.done.slice();
  let completed = false;
  if (st.done.length >= GOAL && st.lastDone !== t) {
    st.streak = st.lastDone === yesterday() ? st.streak + 1 : 1;
    st.best = Math.max(st.best || 0, st.streak);
    st.lastDone = t;
    completed = true;
  }
  save();
  return { completed, streak: st.streak };
}
export function getDaily() {
  const t = today();
  const live = st.lastDone === t || st.lastDone === yesterday();
  const done = st.date === t ? st.done.slice(0, GOAL) : [];
  return { done, n: done.length, goal: GOAL, streak: live ? st.streak : 0, best: st.best || 0, finishedToday: st.lastDone === t };
}
