import {
  findActiveEntitlement,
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
    const claims = await verifySession(env, readCookie(request, "stitchlab_pro_session"), now);
    if (!claims) return jsonResponse({ ok: false, error: "session_invalid" }, 401);
    const entitlement = await findActiveEntitlement(env, claims.cid, now);
    if (!entitlement || Number(entitlement.entitlement_expires_at) !== claims.exp) {
      return jsonResponse({ ok: false, error: "entitlement_inactive" }, 401);
    }
    return jsonResponse({ ok: true, expiresAt: claims.exp });
  } catch {
    return jsonResponse({ ok: false, error: "service_not_configured" }, 503);
  }
}
