// Background job (GitHub Actions): downloads new games, and the rest of everyone's history,
// for every account that used the app in the last 30 days. Runs every 30 minutes.
import { createClient } from '@supabase/supabase-js';
import { makeSync } from '../js/synccore.js';

const URL = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
  console.log(`Missing repository secret(s): ${[!URL && 'SUPABASE_URL', !KEY && 'SUPABASE_SERVICE_ROLE_KEY'].filter(Boolean).join(', ')}. Add them under Settings → Secrets and variables → Actions → Secrets → Repository secrets.`);
  process.exit(0);
}

const db = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { 'User-Agent': 'chess-weak-spot-coach/1.0 (+https://github.com/HotdogTrilogy/chess-coach)' };
const deadline = Date.now() + 9 * 60 * 1000; // stay well inside the job's time limit
const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();

async function all(query) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

const active = new Set((await all(() => db.from('profiles').select('user_id').gt('last_seen', since))).map((p) => p.user_id));
const states = (await all(() => db.from('sync_state').select('user_id, platform, backfill_done'))).filter((s) => active.has(s.user_id));
console.log(`${active.size} active accounts, ${states.length} linked sites`);

let newGames = 0, oldGames = 0, movesFilled = 0, failures = 0;
// New games first for everyone, then history for whoever still needs it
for (const pass of ['new', 'history']) {
  for (const s of states) {
    if (Date.now() > deadline) { console.log('Time budget used up; continuing next run.'); break; }
    const sync = makeSync({ db, userId: s.user_id, headers, pause: 250 });
    try {
      if (pass === 'new') newGames += (await sync.incremental(s.platform)).length;
      else if (!s.backfill_done) oldGames += (await sync.backfillStep(s.platform, 6)).rows.length;
      else movesFilled += (await sync.fillPgnStep(s.platform, 6)).rows.length; // moves for games saved without them
    } catch (e) {
      failures++;
      console.warn(`${pass} sync failed for ${s.platform} account of user ${s.user_id.slice(0, 8)}: ${e.message}`);
    }
  }
}
console.log(`Saved ${newGames} new games and ${oldGames} older games; added moves to ${movesFilled} games. ${failures} failures.`);
