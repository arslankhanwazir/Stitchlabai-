import { sendProActivationEmail } from "../../_shared/payment-email.js";
import {
  hashAccessCode,
  findProCodeByHash,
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
      const codeState = await findProCodeByHash(env, codeHash);
      if (!codeState || codeState.plan !== "pro_studio_pass") {
        return jsonResponse({ ok: false, error: "invalid_code", message: "This Pro access code was not recognised. Check the code in your activation email." }, 401);
      }
      if (codeState.revoked_at !== null) {
        return jsonResponse({ ok: false, error: "code_revoked", message: "This Pro access code was revoked. Contact StitchLab AI support." }, 401);
      }
      if (codeState.redeemed_at !== null) {
        return jsonResponse({ ok: false, error: "code_already_used", message: "This one-time access code has already been activated. Your plan dates are shown in the plan card on this browser." }, 401);
      }
      if (Number(codeState.activation_expires_at) <= now) {
        return jsonResponse({ ok: false, error: "activation_code_expired", message: "This activation code expired before it was used. Submit a new Pro purchase request or contact support." }, 401);
      }
      return jsonResponse({ ok: false, error: "code_not_eligible", message: "This code is not eligible for Pro Studio activation. Contact StitchLab AI support." }, 401);
    }

    const expiresAt = Number(entitlement.entitlement_expires_at);
    const activatedAt = Number(entitlement.redeemed_at || now);
    const token = await signSession(env, entitlement.id, expiresAt, now);
    // Keep the signed cookie long enough to display an expired-plan card.
    // Its JWT exp and every protected server check still enforce the 30-day entitlement.
    const cookie = "stitchlab_pro_session=" + token + "; Path=/api/pro; HttpOnly; Secure; SameSite=Strict; Max-Age=" + (10 * 365 * 24 * 60 * 60);

    let activationEmailSent = false;
    let activationEmailError = null;
    try {
      const order = await env.PRO_ACCESS_DB.prepare(
        "SELECT o.id, o.customer_name, o.customer_email, c.redeemed_at AS activated_at, " +
        "c.entitlement_expires_at AS expires_at " +
        "FROM payment_orders o JOIN pro_access_codes c ON c.id = o.pro_code_id " +
        "WHERE c.id = ? AND o.status = 'approved' AND o.plan_key = 'pro_studio_pass' LIMIT 1"
      ).bind(entitlement.id).first();
      if (order) {
        await env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET activation_email_status = 'sending', activation_email_error = NULL, updated_at = ? WHERE id = ?"
        ).bind(now, order.id).run();
        await sendProActivationEmail(env, order);
        await env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET activation_email_status = 'sent', activation_email_sent_at = ?, activation_email_error = NULL, updated_at = ? WHERE id = ?"
        ).bind(now, now, order.id).run();
        activationEmailSent = true;
      }
    } catch (emailError) {
      activationEmailError = String(emailError && emailError.message ? emailError.message : "Activation email failed").slice(0, 200);
      try {
        await env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET activation_email_status = 'failed', activation_email_error = ?, updated_at = ? WHERE pro_code_id = ?"
        ).bind(activationEmailError, now, entitlement.id).run();
      } catch {}
    }

    return new Response(JSON.stringify({
      ok: true,
      plan: "pro_studio_pass",
      status: "active",
      activatedAt,
      expiresAt,
      activationEmailSent,
      activationEmailError
    }), {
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
