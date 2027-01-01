import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const encoder = new TextEncoder();
let keyCache = null;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function decodeBase64(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0));
}
function derEcdsaToRaw(signature) {
  if (signature.length === 64) return signature;
  let offset = 0;
  if (signature[offset++] !== 0x30) throw new Error("invalid_ecdsa_signature");
  let sequenceLength = signature[offset++];
  if (sequenceLength & 0x80) {
    const lengthBytes = sequenceLength & 0x7f;
    sequenceLength = 0;
    for (let i = 0; i < lengthBytes; i++) sequenceLength = (sequenceLength << 8) | signature[offset++];
  }
  if (signature[offset++] !== 0x02) throw new Error("invalid_ecdsa_signature");
  const rLength = signature[offset++];
  let r = signature.slice(offset, offset + rLength); offset += rLength;
  if (signature[offset++] !== 0x02) throw new Error("invalid_ecdsa_signature");
  const sLength = signature[offset++];
  let s = signature.slice(offset, offset + sLength);
  while (r.length > 32 && r[0] === 0) r = r.slice(1);
  while (s.length > 32 && s[0] === 0) s = s.slice(1);
  if (r.length > 32 || s.length > 32) throw new Error("invalid_ecdsa_signature");
  const raw = new Uint8Array(64);
  raw.set(r, 32 - r.length);
  raw.set(s, 64 - s.length);
  return raw;
}
async function getKeys() {
  if (keyCache && keyCache.expiresAt > Date.now()) return keyCache.keys;
  const response = await fetch("https://www.gstatic.com/admob/reward/verifier-keys.json");
  if (!response.ok) throw new Error("admob_key_fetch_failed");
  const data = await response.json();
  if (!Array.isArray(data.keys) || !data.keys.length) throw new Error("admob_keys_missing");
  keyCache = { keys: data.keys, expiresAt: Date.now() + 23 * 60 * 60 * 1000 };
  return data.keys;
}
Deno.serve(async (req) => {
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  try {
    const url = new URL(req.url);
    const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search;
    const signatureMarker = rawQuery.indexOf("&signature=");
    if (signatureMarker < 0) return json({ error: "signature_missing" }, 400);
    const signedQuery = rawQuery.slice(0, signatureMarker);
    const signatureAndKey = rawQuery.slice(signatureMarker + 1);
    const params = new URLSearchParams(signatureAndKey);
    const signature = params.get("signature");
    const keyId = Number(params.get("key_id"));
    if (!signature || !Number.isFinite(keyId)) return json({ error: "signature_parameters_invalid" }, 400);
    const keys = await getKeys();
    const keyInfo = keys.find((item) => Number(item.keyId) === keyId);
    if (!keyInfo?.base64) return json({ error: "admob_signing_key_not_found" }, 400);
    const publicKey = await crypto.subtle.importKey("spki", decodeBase64(keyInfo.base64), {
      name: "ECDSA", namedCurve: "P-256",
    }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, publicKey, derEcdsaToRaw(decodeBase64(signature)), encoder.encode(signedQuery),
    );
    if (!valid) return json({ error: "signature_invalid" }, 401);
    const userId = url.searchParams.get("user_id") || "";
    const customData = url.searchParams.get("custom_data") || "";
    const transactionId = url.searchParams.get("transaction_id") || "";
    const rewardItem = url.searchParams.get("reward_item") || "";
    const rewardAmount = Number(url.searchParams.get("reward_amount"));
    const adUnit = url.searchParams.get("ad_unit") || "";
    const expectedAdUnit = (Deno.env.get("ADMOB_REWARDED_AD_UNIT_ID") || "").split("/").pop();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) ||
        customData !== "supergoal-coins-50-v1" || !transactionId ||
        rewardItem !== "coins" || rewardAmount !== 50 || !expectedAdUnit || adUnit !== expectedAdUnit) {
      return json({ error: "reward_payload_invalid" }, 400);
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "server_not_configured" }, 500);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await admin.rpc("grant_rewarded_ad_coins", {
      p_user_id: userId, p_transaction_id: transactionId, p_ad_unit_id: adUnit,
      p_reward_item: rewardItem, p_reward_amount: rewardAmount,
      p_verification_metadata: { verified_by: "admob_ssv", key_id: keyId },
    });
    if (error) {
      if (error.message.includes("daily_ad_reward_limit_reached")) return new Response("OK", { status: 200 });
      console.error("Reward grant failed:", error);
      return json({ error: "reward_grant_failed" }, 500);
    }
    return new Response("OK", { status: 200, headers: { "Content-Type": "text/plain" } });
  } catch (error) {
    console.error("AdMob SSV error:", error);
    return json({ error: "ssv_verification_failed" }, 500);
  }
});
