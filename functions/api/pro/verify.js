import {
  hashAccessCode,
  isSameOrigin,
  jsonResponse,
  rateLimitExceeded,
  redeemProCode,
  signSession
} from "../../_shared/pro-access.js";

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 2048) return jsonResponse({ ok: false, error: "request_too_large" }, 413);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return jsonResponse({ ok: false, error: "request_too_large" }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: "invalid_request" }, 400);
  }

  const code = typeof body.code === "string" ? body.code : "";

  try {
    if (!env.PRO_TOKEN_SECRET || env.PRO_TOKEN_SECRET.length < 32) {
      return jsonResponse({ ok: false, error: "service_not_configured" }, 503);
    }
    if (await rateLimitExceeded(request, env, "pro-verify")) {
      return jsonResponse({ ok: false, error: "rate_limited", message: "Too many attempts. Try again in 15 minutes." }, 429);
    }

    const codeHash = await hashAccessCode(code);
    if (!codeHash) return jsonResponse({ ok: false, error: "invalid_code" }, 401);

    const now = Math.floor(Date.now() / 1000);
    const entitlement = await redeemProCode(env, codeHash, now);
    if (!entitlement) {
      return jsonResponse({ ok: false, error: "invalid_or_already_used_code", message: "This Pro code is invalid, expired or has already been redeemed. Contact StitchLab AI support if you recently purchased Pro." }, 401);
    }

    const expiresAt = Number(entitlement.entitlement_expires_at);
    const token = await signSession(env, entitlement.id, expiresAt, now);
    const maxAge = Math.max(0, expiresAt - now);
    const cookie = "stitchlab_pro_session=" + token + "; Path=/api/pro; HttpOnly; Secure; SameSite=Strict; Max-Age=" + maxAge;
    return new Response(JSON.stringify({ ok: true, expiresAt }), {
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
    return jsonResponse({ ok: false, error: "service_not_configured", message: "Pro activation is temporarily unavailable. Contact StitchLab AI support." }, 503);
  }
}
