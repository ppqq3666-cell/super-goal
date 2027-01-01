import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "server_not_configured" }, 500);
  const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const accessToken = authorization.slice("Bearer ".length);
  const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !user) return json({ error: "invalid_session" }, 401);
  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const mode = payload.mode;
  const playerScore = payload.player_score;
  const opponentScore = payload.opponent_score;
  const idempotencyKey = payload.idempotency_key;
  const opponentId = payload.opponent_id ?? null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!["bot", "online", "cup"].includes(String(mode)) ||
      !Number.isInteger(playerScore) || Number(playerScore) < 0 || Number(playerScore) > 99 ||
      !Number.isInteger(opponentScore) || Number(opponentScore) < 0 || Number(opponentScore) > 99 ||
      typeof idempotencyKey !== "string" || !uuidPattern.test(idempotencyKey) ||
      (opponentId !== null && (typeof opponentId !== "string" || !uuidPattern.test(opponentId) || opponentId === user.id))) {
    return json({ error: "invalid_match_payload" }, 400);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error: rateError } = await admin.from("matches")
    .select("id", { count: "exact", head: true }).eq("player_id", user.id).gte("created_at", since);
  if (rateError) return json({ error: "rate_check_failed" }, 500);
  if ((count ?? 0) >= 8) return json({ error: "too_many_matches" }, 429);
  const { data, error } = await admin.rpc("record_match", {
    p_player_id: user.id, p_opponent_id: opponentId, p_mode: mode,
    p_player_score: playerScore, p_opponent_score: opponentScore,
    p_idempotency_key: idempotencyKey,
  });
  if (error) return json({ error: "match_save_failed", detail: error.message }, 400);
  // The season XP RPC is idempotent and caps each player at 20 accepted events per rolling 24 hours.
  const { data: seasonXpGranted, error: xpError } = await admin.rpc("add_season_xp", {
    p_user_id: user.id, p_event_id: idempotencyKey, p_xp: 10,
  });
  if (xpError) return json({ error: "season_progress_failed" }, 500);
  return json({ ok: true, match_id: data, season_xp_granted: Boolean(seasonXpGranted) });
});
