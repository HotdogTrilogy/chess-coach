// Habits: patterns in WHEN and HOW you play, from game headers only (no engine needed).
// Every comparison is rating-adjusted: each game's result is compared with the score the
// two ratings predicted, so tougher opponents at some hour don't masquerade as a "bad hour".

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const TIME_BUCKETS = [
  { key: 'night', label: 'late night', phrase: 'late at night', range: '12–5 AM', from: 0, to: 5 },
  { key: 'morning', label: 'morning', phrase: 'in the morning', range: '5 AM–12 PM', from: 5, to: 12 },
  { key: 'afternoon', label: 'afternoon', phrase: 'in the afternoon', range: '12–5 PM', from: 12, to: 17 },
  { key: 'evening', label: 'evening', phrase: 'in the evening', range: '5–9 PM', from: 17, to: 21 },
  { key: 'late', label: 'night', phrase: 'at night', range: '9 PM–12 AM', from: 21, to: 24 },
];
const SESSION_GAP_MIN = 45; // a new sitting starts after 45+ minutes without starting a game
const MIN_BUCKET = 12;

function headerBlocks(text) {
  return text.replace(/\r\n/g, '\n').split(/\n\s*\n(?=\[Event )/).map((s) => s.trim()).filter((s) => s.startsWith('['));
}
function headers(block) {
  const h = {};
  const re = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m;
  while ((m = re.exec(block))) h[m[1]] = m[2];
  return h;
}
function tcClass(tc) {
  if (!tc || tc === '-' || tc.includes('/')) return 'daily';
  const [b, i] = tc.split('+').map((x) => parseInt(x, 10));
  if (isNaN(b)) return 'daily';
  const est = b + 40 * (i || 0);
  return est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
}
function utc(date, time) {
  if (!date || !time || date.includes('?')) return null;
  const [y, mo, d] = date.split('.').map(Number);
  const [hh, mm, ss] = time.split(':').map(Number);
  if ([y, mo, d, hh, mm].some((x) => isNaN(x))) return null;
  return new Date(Date.UTC(y, mo - 1, d, hh, mm, ss || 0));
}
function plyCount(block) {
  const body = block.replace(/^\[.*\]\s*$/gm, '').replace(/\{[^}]*\}/g, '');
  const nums = body.match(/(\d+)\.(?!\.)/g);
  return nums ? parseInt(nums[nums.length - 1], 10) : null;
}

export function parseHistory(text, username) {
  const user = (username || '').trim().toLowerCase();
  const recs = [];
  for (const b of headerBlocks(text)) {
    const h = headers(b);
    if (h.Variant && !/standard|from position/i.test(h.Variant)) continue;
    const white = (h.White || '').toLowerCase(), black = (h.Black || '').toLowerCase();
    let color = null;
    if (user && white === user) color = 'w'; else if (user && black === user) color = 'b'; else continue;
    const res = h.Result;
    if (!['1-0', '0-1', '1/2-1/2'].includes(res)) continue;
    const score = res === '1/2-1/2' ? 0.5 : ((res === '1-0') === (color === 'w') ? 1 : 0);
    const myElo = parseInt(color === 'w' ? h.WhiteElo : h.BlackElo, 10);
    const opElo = parseInt(color === 'w' ? h.BlackElo : h.WhiteElo, 10);
    const start = utc(h.UTCDate || h.Date, h.UTCTime || h.StartTime);
    const end = utc(h.EndDate, h.EndTime);
    const term = (h.Termination || '').toLowerCase();
    const moves = plyCount(b);
    if (moves !== null && moves < 2 && /abandon/.test(term)) continue;
    recs.push({
      start, end, score, color, cls: tcClass(h.TimeControl), myElo, opElo,
      expected: (!isNaN(myElo) && !isNaN(opElo)) ? 1 / (1 + Math.pow(10, (opElo - myElo) / 400)) : 0.5,
      onTime: /time/.test(term) && !/insufficient/.test(term),
      resigned: /resign/.test(term), moves,
      id: (h.Link || h.Site || '') + (h.UTCDate || '') + (h.UTCTime || '') + (h.White || '') + (h.Black || ''),
    });
  }
  // de-duplicate and sort oldest → newest
  const seen = new Set();
  const out = recs.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  out.sort((a, b) => (a.start?.getTime() || 0) - (b.start?.getTime() || 0));
  return out;
}

function annotateSessions(recs) {
  let session = 0, idx = 0, prev = null;
  for (const r of recs) {
    if (!r.start || r.cls === 'daily') { r.session = null; continue; }
    const gapMin = prev ? (r.start - (prev.end || prev.start)) / 60000 : Infinity;
    const newSession = !prev || gapMin > SESSION_GAP_MIN || (r.start - prev.start) / 60000 > SESSION_GAP_MIN + 30;
    if (newSession) { session++; idx = 0; }
    idx++;
    r.session = session; r.inSession = idx;
    r.prevScore = newSession ? null : prev.score;
    r.prev2Lost = !newSession && prev.score === 0 && prev.prevScore === 0;
    r.requeueSec = (!newSession && prev.end) ? (r.start - prev.end) / 1000 : null;
    prev = r;
  }
}

function stats(arr) {
  const n = arr.length;
  if (!n) return { n: 0 };
  const score = arr.reduce((s, r) => s + r.score, 0) / n;
  const resid = arr.map((r) => r.score - r.expected);
  const mean = resid.reduce((s, x) => s + x, 0) / n;
  const v = n > 1 ? resid.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0.25;
  const w = arr.filter((r) => r.score === 1).length, d = arr.filter((r) => r.score === 0.5).length;
  return { n, score, mean, v, w, d, l: n - w - d };
}
function compare(bucket, rest) {
  const a = stats(bucket), b = stats(rest);
  if (a.n < MIN_BUCKET || b.n < MIN_BUCKET) return { a, b, z: 0, diff: 0, elo: 0, sig: false };
  const diff = a.mean - b.mean;
  // pooled variance: small buckets of all-losses would otherwise look falsely certain
  const vp = ((a.n - 1) * a.v + (b.n - 1) * b.v) / Math.max(1, a.n + b.n - 2);
  const se = Math.sqrt(Math.max(vp, 0.15) * (1 / a.n + 1 / b.n));
  const z = diff / se;
  const elo = Math.round(diff * 695); // ~7 rating points per 1% of score near 50%
  return { a, b, z, diff, elo, sig: Math.abs(z) >= 3 && Math.abs(diff) >= 0.06, maybe: Math.abs(z) >= 2.3 && Math.abs(z) < 3 && Math.abs(diff) >= 0.06 }; // strict threshold: many comparisons are made
}

function withPool(groups, pool) { return groups.map((g) => ({ ...g, pool })); }
function groupBy(recs, fn, order) {
  const g = {};
  for (const r of recs) { const k = fn(r); if (k === null || k === undefined) continue; (g[k] = g[k] || []).push(r); }
  const keys = order || Object.keys(g);
  return keys.filter((k) => g[k]).map((k) => ({ key: k, recs: g[k] }));
}

export function buildHabits(recs, now = new Date()) {
  annotateSessions(recs);
  const timed = recs.filter((r) => r.start && r.cls !== 'daily');
  const H = { total: recs.length, timed: timed.length, dimensions: [], insights: [], possible: [], range: null };
  if (timed.length) H.range = { from: timed[0].start, to: timed[timed.length - 1].start };
  else if (recs.length) H.range = { from: null, to: null };
  H.overall = stats(recs);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  H.tz = tz;

  const dim = (id, title, groups, labelOf, adviceOf) => {
    const d = { id, title, rows: [] };
    for (const g of groups) {
      const inB = new Set(g.recs);
      const rest = (g.pool || recs).filter((r) => !inB.has(r));
      const c = compare(g.recs, rest);
      const row = { key: g.key, label: labelOf(g.key), ...c };
      d.rows.push(row);
      const skip = id === 'afterLoss' && g.key === 'win' && c.diff > 0; // "wins help" isn't actionable
      if (c.sig && !skip) H.insights.push({ dim: id, row, text: adviceOf(g.key, row, d) });
      else if (c.maybe && !(id === 'afterLoss' && g.key === 'win' && c.diff > 0)) H.possible.push({ dim: id, row, text: adviceOf(g.key, row, d) });
    }
    H.dimensions.push(d);
    return d;
  };

  // 1. Time of day (local)
  const hourBucket = (r) => { const h = r.start.getHours(); return TIME_BUCKETS.find((b) => h >= b.from && h < b.to).key; };
  const tb = Object.fromEntries(TIME_BUCKETS.map((b) => [b.key, b]));
  const tod = dim('time', 'Time of day', withPool(groupBy(timed, hourBucket, TIME_BUCKETS.map((b) => b.key)), timed), (k) => `${cap(tb[k].label)} (${tb[k].range})`,
    (k, row) => row.diff < 0
      ? { tone: 'bad', title: `You play worse ${tb[k].phrase}`, body: `You score ${pct(row.a.score)} ${tb[k].phrase} (${tb[k].range}, ${row.a.n} games) vs ${pct(row.b.score)} at other times. Adjusted for your opponents' ratings, that's like playing about ${Math.abs(row.elo)} rating points weaker.`, tip: `Consider skipping rated games ${tb[k].phrase}. Do puzzles or play unrated then instead.` }
      : { tone: 'good', title: `You play best ${tb[k].phrase}`, body: `You score ${pct(row.a.score)} ${tb[k].phrase} (${tb[k].range}, ${row.a.n} games) vs ${pct(row.b.score)} otherwise — about ${row.elo} rating points stronger than usual.`, tip: `Play your most important games, like tournaments or rating pushes, ${tb[k].phrase}.` });
  tod.bucketOf = hourBucket;

  // 2. Day of week
  dim('day', 'Day of the week', withPool(groupBy(timed, (r) => r.start.getDay(), [1, 2, 3, 4, 5, 6, 0].map(String)), timed), (k) => DAY[k],
    (k, row) => row.diff < 0
      ? { tone: 'bad', title: `${DAY[k]}s are rough for you`, body: `You score ${pct(row.a.score)} on ${DAY[k]}s (${row.a.n} games) vs ${pct(row.b.score)} on other days — about ${Math.abs(row.elo)} rating points weaker.`, tip: `Go easy on rated games on ${DAY[k]}s.` }
      : { tone: 'good', title: `You're strongest on ${DAY[k]}s`, body: `You score ${pct(row.a.score)} on ${DAY[k]}s (${row.a.n} games) vs ${pct(row.b.score)} on other days.`, tip: `${DAY[k]} is a good day to push your rating.` });

  // 3. Position within a sitting
  const sessRecs = timed.filter((r) => r.session !== null);
  const sessKey = (r) => (r.inSession === 1 ? '1' : r.inSession <= 3 ? '2-3' : r.inSession <= 6 ? '4-6' : '7+');
  const sessGroups = groupBy(sessRecs, sessKey, ['1', '2-3', '4-6', '7+']).map((g) => ({ ...g, pool: sessRecs }));
  dim('session', 'Game number in a sitting', sessGroups, (k) => (k === '1' ? 'First game' : `Games ${k}`),
    (k, row) => row.diff < 0
      ? (k === '1'
        ? { tone: 'bad', title: 'Your first game of a sitting is your weakest', body: `You score ${pct(row.a.score)} in your first game (${row.a.n} sittings) vs ${pct(row.b.score)} afterwards — about ${Math.abs(row.elo)} points weaker.`, tip: 'Warm up with a few puzzles or an unrated game before your first rated game.' }
        : { tone: 'bad', title: 'Long sittings cost you', body: `By game ${k.replace('+', ' and later')} of a sitting you score ${pct(row.a.score)} (${row.a.n} games) vs ${pct(row.b.score)} in earlier games — about ${Math.abs(row.elo)} points weaker.`, tip: `Set a limit of about ${parseInt(k, 10) - 1 || 3} games per sitting, then take a real break.` })
      : { tone: 'good', title: `You hit your stride in games ${k}`, body: `In games ${k} of a sitting you score ${pct(row.a.score)} (${row.a.n} games) vs ${pct(row.b.score)} otherwise.`, tip: 'Your sweet spot is in this range: start with lower-stakes games, then play your important ones.' });

  // 4. Tilt: after a loss vs after a win/draw (same sitting)
  const contRecs = sessRecs.filter((r) => r.prevScore !== null);
  const tiltGroups = groupBy(contRecs, (r) => (r.prev2Lost ? '2loss' : r.prevScore === 0 ? 'loss' : 'win'), ['win', 'loss', '2loss']).map((g) => ({ ...g, pool: contRecs }));
  dim('afterLoss', 'Right after the previous game', tiltGroups, (k) => ({ win: 'After a win or draw', loss: 'After one loss', '2loss': 'After 2+ losses in a row' }[k]),
    (k, row) => row.diff < 0 && k !== 'win'
      ? { tone: 'bad', title: k === '2loss' ? 'Losing streaks snowball' : 'You tilt after a loss', body: `${k === '2loss' ? 'After two losses in a row' : 'Right after a loss'}, your next game in the same sitting scores ${pct(row.a.score)} (${row.a.n} games) vs ${pct(row.b.score)} otherwise — about ${Math.abs(row.elo)} rating points weaker.`, tip: k === '2loss' ? 'Make it a rule: after two losses in a row, stop for the day.' : 'After a loss, take 10 minutes away from the board before the next game.' }
      : row.diff < 0
        ? { tone: 'bad', title: 'Wins make you careless', body: `After a win, your next game scores ${pct(row.a.score)} (${row.a.n} games) vs ${pct(row.b.score)} otherwise.`, tip: 'Treat the game after a win like a fresh start: slow down for the first 10 moves.' }
        : { tone: 'good', title: k === 'win' ? 'You ride momentum well' : 'You bounce back from losses', body: `${k === 'win' ? 'After a win' : 'After a loss'} you score ${pct(row.a.score)} (${row.a.n} games) vs ${pct(row.b.score)} otherwise.`, tip: 'Keep doing what you do between games.' });

  // Quick requeue after a loss (when end times are known)
  const req = contRecs.filter((r) => r.prevScore === 0 && r.requeueSec !== null);
  if (req.length >= 2 * MIN_BUCKET) {
    const fast = req.filter((r) => r.requeueSec < 60), slow = req.filter((r) => r.requeueSec >= 60);
    const c = compare(fast, slow);
    const row = { key: 'requeue', label: 'New game within 1 min of a loss', ...c };
    H.requeue = row;
    if (c.sig && c.diff < 0) H.insights.push({ dim: 'afterLoss', row, text: { tone: 'bad', title: 'Instant rematches after losses hurt', body: `When you start a new game within a minute of losing, you score ${pct(c.a.score)} (${c.a.n} games) vs ${pct(c.b.score)} when you wait longer.`, tip: 'After a loss, wait a few minutes before queuing again.' } });
  }

  // 5. Opponent strength (relative to expectation)
  const oppKey = (r) => (isNaN(r.opElo) || isNaN(r.myElo) ? null : r.opElo - r.myElo <= -100 ? 'lower' : r.opElo - r.myElo >= 100 ? 'higher' : 'similar');
  dim('opp', 'Opponent rating', groupBy(recs, oppKey, ['lower', 'similar', 'higher']), (k) => ({ lower: '100+ lower rated', similar: 'Within 100 points', higher: '100+ higher rated' }[k]),
    (k, row) => row.diff < 0
      ? { tone: 'bad', title: k === 'lower' ? 'You underestimate lower-rated players' : k === 'higher' ? 'Stronger opponents intimidate you' : 'Even matchups go against you', body: `Against ${k === 'lower' ? 'lower-rated' : k === 'higher' ? 'higher-rated' : 'similarly rated'} opponents you do about ${Math.abs(row.elo)} rating points worse than the ratings predict (${row.a.n} games).`, tip: k === 'lower' ? 'Play lower-rated opponents with full focus. Upsets come from careless moves.' : k === 'higher' ? 'Play the board, not the rating. Stronger players blunder too.' : 'Review your close games: these are the ones that decide your rating.' }
      : { tone: 'good', title: k === 'higher' ? 'You rise to the challenge' : 'You convert against weaker players', body: `Against ${k === 'lower' ? 'lower-rated' : k === 'higher' ? 'higher-rated' : 'similarly rated'} opponents you do about ${row.elo} points better than the ratings predict (${row.a.n} games).`, tip: k === 'higher' ? 'Challenge stronger players; you hold your own.' : 'Keep it up.' });

  // 6. Color
  dim('color', 'Color', groupBy(recs, (r) => r.color, ['w', 'b']), (k) => (k === 'w' ? 'White' : 'Black'),
    (k, row) => ({ tone: row.diff < 0 ? 'bad' : 'good', title: row.diff < 0 ? `You struggle with ${k === 'w' ? 'White' : 'Black'}` : `You're much stronger with ${k === 'w' ? 'White' : 'Black'}`, body: `You score ${pct(row.a.score)} with ${k === 'w' ? 'White' : 'Black'} (${row.a.n} games) vs ${pct(row.b.score)} with ${k === 'w' ? 'Black' : 'White'}.`, tip: row.diff < 0 ? `Your ${k === 'w' ? 'White' : 'Black'} openings are worth a closer look. See the Openings tab.` : '' }));

  // 7. Time control (only meaningful with several)
  const tcs = groupBy(recs, (r) => r.cls, ['bullet', 'blitz', 'rapid', 'classical', 'daily']);
  if (tcs.length > 1) dim('tc', 'Time control', tcs, cap,
    (k, row) => ({ tone: row.diff < 0 ? 'bad' : 'good', title: row.diff < 0 ? `${cap(k)} is your weakest format` : `${cap(k)} suits you best`, body: `Compared with your rating in each format, you do about ${Math.abs(row.elo)} points ${row.diff < 0 ? 'worse' : 'better'} in ${k} (${row.a.n} games).`, tip: row.diff < 0 ? `Play more ${k === 'bullet' ? 'blitz or rapid' : 'slower games'} if improvement is the goal.` : '' }));

  // 8. Losing on time
  const losses = recs.filter((r) => r.score === 0);
  const timeLosses = losses.filter((r) => r.onTime);
  H.timeLossShare = losses.length ? timeLosses.length / losses.length : 0;
  H.lossesN = losses.length;
  if (losses.length >= 10 && H.timeLossShare >= 0.3) {
    H.insights.push({ dim: 'clock', row: { a: { n: losses.length } }, text: { tone: 'bad', title: 'The clock beats you more than your opponents do', body: `${pct(H.timeLossShare)} of your losses (${timeLosses.length} of ${losses.length}) were on time.`, tip: 'Play with increment (e.g. 10+5 or 3+2), and decide faster in the opening, where you should know your moves.' } });
  }
  // early resignations
  const resignedEarly = losses.filter((r) => r.resigned && r.moves !== null && r.moves <= 20);
  if (losses.length >= 15 && resignedEarly.length / losses.length >= 0.25) {
    H.insights.push({ dim: 'clock', row: { a: { n: losses.length } }, text: { tone: 'bad', title: 'You resign early', body: `${pct(resignedEarly.length / losses.length)} of your losses were resignations by move 20.`, tip: 'At club level, opponents often fail to convert. Play on when you are down a pawn or a minor piece.' } });
  }

  // Sort insights: strongest evidence first
  H.insights.sort((x, y) => Math.abs(y.row.z || 0) - Math.abs(x.row.z || 0));
  H.possible.sort((x, y) => Math.abs(y.row.z || 0) - Math.abs(x.row.z || 0));

  // Right now
  H.now = rightNow(H, recs, tod, now);
  return H;
}

function rightNow(H, recs, tod, now) {
  const notes = [];
  const h = now.getHours();
  const curBucket = TIME_BUCKETS.find((b) => h >= b.from && h < b.to);
  const todRow = tod.rows.find((r) => r.key === curBucket.key);
  if (todRow && todRow.sig) {
    if (todRow.diff < 0) {
      const best = tod.rows.filter((r) => r.a.n >= MIN_BUCKET).sort((a, b) => b.a.mean - a.a.mean)[0];
      notes.push({ tone: 'bad', text: `It's ${curBucket.label} now — you've scored ${pct(todRow.a.score)} at this time over ${todRow.a.n} games, vs ${pct(todRow.b.score)} otherwise.${best && best.key !== curBucket.key ? ` Your best time is ${TIME_BUCKETS.find((b) => b.key === best.key).phrase}.` : ''}` });
    } else notes.push({ tone: 'good', text: `It's ${curBucket.label} now — your best time to play (${pct(todRow.a.score)} over ${todRow.a.n} games).` });
  }
  const dayDim = H.dimensions.find((d) => d.id === 'day');
  const dayRow = dayDim && dayDim.rows.find((r) => String(r.key) === String(now.getDay()));
  if (dayRow && dayRow.sig && dayRow.diff < 0) notes.push({ tone: 'bad', text: `It's ${DAY[now.getDay()]} — historically one of your weaker days (${pct(dayRow.a.score)} over ${dayRow.a.n} games).` });
  // current sitting
  const last = recs[recs.length - 1];
  if (last && last.start && (now - (last.end || last.start)) / 60000 < SESSION_GAP_MIN && last.session !== null) {
    const sitting = recs.filter((r) => r.session === last.session);
    const streak = [];
    for (let i = sitting.length - 1; i >= 0 && sitting[i].score === 0; i--) streak.push(sitting[i]);
    const tilt = H.dimensions.find((d) => d.id === 'afterLoss');
    const tiltRow = tilt && tilt.rows.find((r) => r.key === (streak.length >= 2 ? '2loss' : 'loss'));
    if (streak.length >= 1 && tiltRow && tiltRow.sig && tiltRow.diff < 0) {
      notes.push({ tone: 'bad', text: `You've lost your last ${streak.length > 1 ? streak.length + ' games' : 'game'} in this sitting. Your next game after ${streak.length > 1 ? 'a losing streak' : 'a loss'} usually scores ${pct(tiltRow.a.score)}. Take a break first.` });
    }
    const sess = H.dimensions.find((d) => d.id === 'session');
    const k = sitting.length + 1;
    const key = k === 1 ? '1' : k <= 3 ? '2-3' : k <= 6 ? '4-6' : '7+';
    const sRow = sess && sess.rows.find((r) => r.key === key);
    if (sRow && sRow.sig && sRow.diff < 0 && key !== '1') notes.push({ tone: 'bad', text: `This would be game ${k} of your current sitting. Your results drop off from here (${pct(sRow.a.score)} over ${sRow.a.n} games).` });
  }
  return notes;
}

const pct = (x) => Math.round(x * 100) + '%';
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Saved-game rows (from an account) → the same records parseHistory makes from PGN.
const ROW_CLASS = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'daily' };
export function rowsToRecords(rows) {
  const recs = rows.filter((r) => r.score !== null && r.score !== undefined && r.color).map((r) => {
    const myElo = r.my_rating ?? NaN, opElo = r.opp_rating ?? NaN;
    return {
      start: r.started_at ? new Date(r.started_at) : (r.ended_at ? new Date(r.ended_at) : null),
      end: r.ended_at ? new Date(r.ended_at) : null,
      score: r.score, color: r.color, cls: ROW_CLASS[r.time_class] || 'rapid', myElo, opElo,
      expected: (!isNaN(myElo) && !isNaN(opElo)) ? 1 / (1 + Math.pow(10, (opElo - myElo) / 400)) : 0.5,
      onTime: r.termination === 'timeout', resigned: r.termination === 'resigned', moves: r.plies ? Math.ceil(r.plies / 2) : null,
      id: r.platform + r.game_id,
    };
  });
  recs.sort((a, b) => (a.start?.getTime() || 0) - (b.start?.getTime() || 0));
  return recs;
}
