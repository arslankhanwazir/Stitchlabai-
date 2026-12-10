import { rateLimitExceeded } from "../../_shared/pro-access.js";
import { createAdminCookie, isSameOrigin, jsonResponse, verifyAdminPassword } from "../../_shared/payment-admin.js";

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return jsonResponse({ ok: false, error: "request_too_large" }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: "invalid_request" }, 400);
  }

  try {
    if (await rateLimitExceeded(request, env, "payment-admin-login")) {
      return jsonResponse({ ok: false, error: "rate_limited", message: "Too many login attempts. Try again in 15 minutes." }, 429);
    }
    if (!await verifyAdminPassword(env, body.secret)) {
      return jsonResponse({ ok: false, error: "invalid_credentials", message: "Admin password is incorrect." }, 401);
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Set-Cookie": await createAdminCookie(env)
      }
    });
  } catch {
    return jsonResponse({ ok: false, error: "admin_not_configured", message: "Payment administration is not configured." }, 503);
  }
}
