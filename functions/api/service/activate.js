import { isSameOrigin, jsonResponse } from "../../_shared/pro-access.js";

async function hashToken(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function makeSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  if (!env.PRO_ACCESS_DB) return jsonResponse({ ok: false, error: "database_unavailable" }, 503);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return jsonResponse({ ok: false, error: "request_too_large" }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: "invalid_request" }, 400);
  }
  const accessToken = typeof body.token === "string" ? body.token : "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(accessToken)) {
    return jsonResponse({ ok: false, error: "invalid_or_expired_project_link" }, 401);
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const accessHash = await hashToken(accessToken);
    const sessionToken = makeSessionToken();
    const sessionHash = await hashToken(sessionToken);
    const sessionExpiresAt = now + 10 * 365 * 24 * 60 * 60;

    const consumed = await env.PRO_ACCESS_DB.prepare(
      "UPDATE payment_orders SET service_access_token_used_at = ?, " +
      "service_session_token_hash = ?, service_session_expires_at = ?, updated_at = ? " +
      "WHERE service_access_token_hash = ? AND plan_key = 'architect_audit' " +
      "AND status = 'approved' AND service_access_token_used_at IS NULL " +
      "AND service_access_token_expires_at > ? RETURNING id"
    ).bind(now, sessionHash, sessionExpiresAt, now, accessHash, now).first();

    if (!consumed) {
      return jsonResponse({
        ok: false,
        error: "invalid_or_expired_project_link",
        message: "This project link is invalid, expired or already used. Contact StitchLab AI support to request a fresh link."
      }, 401);
    }

    const cookie = "stitchlab_audit_session=" + sessionToken +
      "; Path=/api/service; HttpOnly; Secure; SameSite=Strict; Max-Age=" + (10 * 365 * 24 * 60 * 60);
    return new Response(JSON.stringify({ ok: true, status: "active" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Set-Cookie": cookie
      }
    });
  } catch {
    return jsonResponse({ ok: false, error: "service_activation_unavailable" }, 503);
  }
}
