// Chess Coach: AI coach gateway (Supabase Edge Function "coach").
// - Only signed-in users listed in public.coach_access can use it.
// - Each user has a daily limit (coach_access.daily_limit), counted in public.coach_usage.
// - The Anthropic API key lives in the function's secrets (ANTHROPIC_API_KEY), never in the website.
// - Replies stream back to the page as they're written.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = Deno.env.get('COACH_MODEL') || 'claude-sonnet-5-5';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PLAN_RULES = `Write a personalized coaching plan for this player.
- Base every point on the data. Refer to their actual openings, moves and patterns.
- If "habits" has entries (patterns in when and how they play), weave the strongest into the plan (for example when to play, session limits).
- Sections, using markdown "## " headings: "What's costing you the most" (top 2-3 issues, why they happen, one concrete habit each), "Your openings" (their 2-3 most played openings: key ideas and the fix for their early slips), "This week's training" (a simple 7-day routine using puzzles from their own games, with minutes per day).
- Under 450 words. Short bullet points. No preamble.`;

const SYSTEM = `You are an experienced, encouraging chess coach inside the Chess Coach app. You talk to one player about their own games.
You are given an engine-based analysis of the player's games as JSON (DATA). Ground every claim in DATA; if DATA doesn't cover a question, say so briefly and give general advice labelled as general.
Positions are given as FEN; moves in SAN. Never invent games, moves or statistics. Keep answers short and practical: bullet points, concrete habits, specific openings and moves.
Stay on chess and this player's improvement. If asked about something unrelated, steer back politely.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: userData } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (!user) return json({ error: 'not_signed_in' }, 401);

  const { data: access } = await admin.from('coach_access').select('daily_limit').eq('user_id', user.id).maybeSingle();
  if (!access) return json({ error: 'not_enabled' }, 403);

  let body: { check?: boolean; mode?: string; data?: unknown; messages?: { role: string; content: string }[] };
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (body.check) {
    const { data: u } = await admin.from('coach_usage').select('count').eq('user_id', user.id).eq('day', new Date().toISOString().slice(0, 10)).maybeSingle();
    return json({ enabled: true, used: u?.count || 0, limit: access.daily_limit });
  }

  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return json({ error: 'no_api_key' }, 500);

  // Count this request against today's limit
  const { data: used, error: bumpErr } = await admin.rpc('coach_bump', { uid: user.id });
  if (bumpErr) return json({ error: 'usage_error' }, 500);
  if ((used as number) > access.daily_limit) return json({ error: 'daily_limit', limit: access.daily_limit }, 429);

  const data = JSON.stringify(body.data ?? {}).slice(0, 40000);
  let messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (body.mode === 'plan' || !messages.length) messages = [{ role: 'user', content: PLAN_RULES }];
  if (messages[0].role !== 'user') messages = messages.slice(1);

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 1400, stream: true, system: `${SYSTEM}\n\nDATA:\n${data}`, messages }),
  });
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    console.error('Anthropic error', upstream.status, detail.slice(0, 500));
    return json({ error: 'ai_error', status: upstream.status }, 502);
  }
  // Pass the stream straight through (server-sent events)
  return new Response(upstream.body, { headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
});
