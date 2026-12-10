import { jsonResponse } from "../../_shared/pro-access.js";
import { processProExpiryNotifications } from "../../_shared/pro-lifecycle.js";

async function matchesSecret(received, expected) {
  if (typeof received !== "string" || typeof expected !== "string" || !received || !expected) return false;
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(received)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected))
  ]);
  const a = new Uint8Array(left), b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
}

export async function onRequestPost({ request, env }) {
  const expected = String(env.PRO_EXPIRY_CRON_SECRET || "");
  const authorization = request.headers.get("Authorization") || "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!await matchesSecret(supplied, expected)) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  try {
    const result = await processProExpiryNotifications(env);
    return jsonResponse({ ok: true, processedAt: new Date().toISOString(), ...result });
  } catch {
    return jsonResponse({ ok: false, error: "expiry_processing_failed" }, 503);
  }
}
