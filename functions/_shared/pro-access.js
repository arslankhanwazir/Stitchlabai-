const TOKEN_ISSUER = "stitchlabai-workplan";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_SESSION_SECONDS = 10 * 365 * 24 * 60 * 60;
const RATE_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT = 8;

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin"
    }
  });
}

export function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function normalizeAccessCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function hashAccessCode(value) {
  const normalized = normalizeAccessCode(value);
  if (normalized.length < 12 || normalized.length > 80) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function base64urlEncode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64urlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), character => character.charCodeAt(0)));
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSession(env, codeId, entitlementExpiresAt, now = Math.floor(Date.now() / 1000)) {
  if (!env.PRO_TOKEN_SECRET || env.PRO_TOKEN_SECRET.length < 32) {
    throw new Error("PRO_TOKEN_SECRET is not configured");
  }
  if (typeof codeId !== "string" || !codeId || !Number.isInteger(entitlementExpiresAt) || entitlementExpiresAt <= now) {
    throw new Error("A valid active entitlement is required to issue a session");
  }
  const header = base64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64urlEncode(JSON.stringify({
    iss: TOKEN_ISSUER,
    sub: "pro",
    cid: codeId,
    iat: now,
    exp: entitlementExpiresAt,
    jti: crypto.randomUUID(),
    v: 1
  }));
  const unsigned = header + "." + payload;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importHmacKey(env.PRO_TOKEN_SECRET),
    new TextEncoder().encode(unsigned)
  );
  const binary = Array.from(new Uint8Array(signature), byte => String.fromCharCode(byte)).join("");
  return unsigned + "." + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function verifySession(env, token, now = Math.floor(Date.now() / 1000), allowExpired = false) {
  if (!env.PRO_TOKEN_SECRET || env.PRO_TOKEN_SECRET.length < 32 || typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64urlDecode(parts[0]));
    const payload = JSON.parse(base64urlDecode(parts[1]));
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;
    if (payload.iss !== TOKEN_ISSUER || payload.sub !== "pro" || payload.v !== 1) return null;
    if (typeof payload.cid !== "string" || !payload.cid) return null;
    if (!Number.isInteger(payload.exp) || (!allowExpired && payload.exp <= now) || !Number.isInteger(payload.iat) || payload.iat > now + 60) return null;
    if (payload.exp - payload.iat > MAX_SESSION_SECONDS + 60) return null;
    const signatureText = parts[2].replace(/-/g, "+").replace(/_/g, "/");
    const padded = signatureText + "=".repeat((4 - signatureText.length % 4) % 4);
    const signature = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
    const valid = await crypto.subtle.verify(
      "HMAC",
      await importHmacKey(env.PRO_TOKEN_SECRET),
      signature,
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    return valid ? payload : null;
  } catch {
    return null;
  }
}

export async function redeemProCode(env, codeHash, now = Math.floor(Date.now() / 1000)) {
  if (!env.PRO_ACCESS_DB) throw new Error("PRO_ACCESS_DB D1 binding is not configured");
  if (typeof codeHash !== "string" || !/^[a-f0-9]{64}$/.test(codeHash)) return null;
  return env.PRO_ACCESS_DB.prepare(
    "UPDATE pro_access_codes " +
    "SET redeemed_at = ?, " +
    "entitlement_expires_at = ? + COALESCE((" +
      "SELECT MAX(previous.entitlement_expires_at) - ? " +
      "FROM pro_access_codes previous " +
      "JOIN payment_orders previous_order ON previous_order.pro_code_id = previous.id " +
      "JOIN payment_orders current_order ON current_order.pro_code_id = pro_access_codes.id " +
      "WHERE lower(previous_order.customer_email) = lower(current_order.customer_email) " +
      "AND previous.plan = 'pro_studio_pass' AND previous.id != pro_access_codes.id " +
      "AND previous.revoked_at IS NULL AND previous.entitlement_expires_at > ?" +
    "), 0) " +
    "WHERE code_hash = ? AND plan = 'pro_studio_pass' AND redeemed_at IS NULL " +
    "AND activation_expires_at > ? AND revoked_at IS NULL " +
    "AND EXISTS (SELECT 1 FROM payment_orders approved_order " +
      "WHERE approved_order.pro_code_id = pro_access_codes.id " +
      "AND approved_order.plan_key = 'pro_studio_pass' AND approved_order.status = 'approved') " +
    "RETURNING id, redeemed_at, entitlement_expires_at"
  ).bind(now, now + SESSION_SECONDS, now, now, codeHash, now).first();
}

export async function findProCodeByHash(env, codeHash) {
  if (!env.PRO_ACCESS_DB) throw new Error("PRO_ACCESS_DB D1 binding is not configured");
  return env.PRO_ACCESS_DB.prepare(
    "SELECT plan, activation_expires_at, redeemed_at, revoked_at " +
    "FROM pro_access_codes WHERE code_hash = ? LIMIT 1"
  ).bind(codeHash).first();
}

export async function findProEntitlement(env, codeId) {
  if (!env.PRO_ACCESS_DB) throw new Error("PRO_ACCESS_DB D1 binding is not configured");
  return env.PRO_ACCESS_DB.prepare(
    "SELECT id, plan, redeemed_at, entitlement_expires_at, revoked_at " +
    "FROM pro_access_codes WHERE id = ? AND plan = 'pro_studio_pass' LIMIT 1"
  ).bind(codeId).first();
}

export async function findActiveEntitlement(env, codeId, now = Math.floor(Date.now() / 1000)) {
  const entitlement = await findProEntitlement(env, codeId);
  if (!entitlement || entitlement.revoked_at !== null ||
      entitlement.entitlement_expires_at === null ||
      Number(entitlement.entitlement_expires_at) <= now) return null;
  return entitlement;
}

export async function rateLimitExceeded(request, env, scope = "pro-verify", now = Math.floor(Date.now() / 1000)) {
  if (!env.PRO_ACCESS_DB) throw new Error("PRO_ACCESS_DB D1 binding is not configured");
  if (!env.PRO_TOKEN_SECRET || env.PRO_TOKEN_SECRET.length < 32) throw new Error("PRO_TOKEN_SECRET is not configured");
  const normalizedScope = /^[a-z0-9_-]{1,40}$/.test(scope) ? scope : "default";
  const ip = request.headers.get("CF-Connecting-IP") || "unknown-client";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("rate-limit|" + normalizedScope + "|" + ip + "|" + env.PRO_TOKEN_SECRET)
  );
  const clientHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const cutoff = now - RATE_WINDOW_SECONDS;
  const row = await env.PRO_ACCESS_DB.prepare(
    "INSERT INTO pro_access_attempts (client_hash, window_started_at, attempts) VALUES (?, ?, 1) " +
    "ON CONFLICT(client_hash) DO UPDATE SET " +
    "window_started_at = CASE WHEN pro_access_attempts.window_started_at <= ? THEN ? ELSE pro_access_attempts.window_started_at END, " +
    "attempts = CASE WHEN pro_access_attempts.window_started_at <= ? THEN 1 ELSE pro_access_attempts.attempts + 1 END " +
    "RETURNING attempts"
  ).bind(clientHash, now, cutoff, now, cutoff).first();
  return !row || Number(row.attempts) > RATE_LIMIT;
}
