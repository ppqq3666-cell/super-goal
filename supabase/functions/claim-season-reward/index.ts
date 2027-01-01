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
  const { data: { user }, error: authError } = await userClient.auth.getUser(authorization.slice("Bearer ".length));
  if (authError || !user) return json({ error: "invalid_session" }, 401);

  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const seasonId = payload.season_id;
  const track = payload.track;
  const level = payload.level;
  if (typeof seasonId !== "string" || !/^season_[a-z0-9_]{1,30}$/.test(seasonId) ||
      (track !== "free" && track !== "premium") ||
      !Number.isInteger(level) || Number(level) < 1 || Number(level) > 100) {
    return json({ error: "invalid_claim_payload" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.rpc("claim_season_reward", {
    p_user_id: user.id, p_season_id: seasonId, p_track: track, p_level: level,
  });
  if (error) {
    const known = ["season_not_active", "season_level_not_reached", "premium_pass_required", "season_reward_not_found", "season_reward_already_claimed"];
    const reason = known.find((value) => error.message.includes(value));
    return json({ error: reason || "claim_failed" }, reason ? 409 : 400);
  }
  return json(data ?? { ok: true });
});
