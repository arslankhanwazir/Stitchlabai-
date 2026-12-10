import {
  findProEntitlement,
  isSameOrigin,
  jsonResponse,
  verifySession
} from "../../_shared/pro-access.js";

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return "";
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  try {
    const now = Math.floor(Date.now() / 1000);
    const claims = await verifySession(env, readCookie(request, "stitchlab_pro_session"), now, true);
    if (!claims) return jsonResponse({ ok: false, error: "session_invalid" }, 401);

    const entitlement = await findProEntitlement(env, claims.cid);
    if (!entitlement || Number(entitlement.entitlement_expires_at) !== claims.exp) {
      return jsonResponse({ ok: false, error: "entitlement_inactive" }, 401);
    }

    const expiresAt = Number(entitlement.entitlement_expires_at);
    const activatedAt = Number(entitlement.redeemed_at);
    const status = entitlement.revoked_at !== null ? "revoked" : expiresAt <= now ? "expired" : "active";
    const cookie = "stitchlab_pro_session=" + readCookie(request, "stitchlab_pro_session") +
      "; Path=/api/pro; HttpOnly; Secure; SameSite=Strict; Max-Age=" + (10 * 365 * 24 * 60 * 60);
    return new Response(JSON.stringify({
      ok: status === "active",
      validSession: true,
      plan: "pro_studio_pass",
      planLabel: "Pro Studio Pass",
      status,
      activatedAt,
      expiresAt,
      checkedAt: now,
      renewalUrl: "https://stitchlabai.space/workplan-studio#pricing"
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
    return jsonResponse({ ok: false, error: "service_not_configured" }, 503);
  }
}
