import { isSameOrigin, jsonResponse } from "../../_shared/pro-access.js";

async function hashToken(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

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
    const token = readCookie(request, "stitchlab_audit_session");
    if (!token || token.length > 128) return jsonResponse({ ok: false, error: "session_invalid" }, 401);
    const tokenHash = await hashToken(token);
    const order = await env.PRO_ACCESS_DB.prepare(
      "SELECT id, customer_name, customer_email, plan_label, reviewed_at, service_session_expires_at " +
      "FROM payment_orders WHERE service_session_token_hash = ? " +
      "AND service_session_expires_at > ? AND status = 'approved' " +
      "AND plan_key = 'architect_audit' LIMIT 1"
    ).bind(tokenHash, now).first();
    if (!order) return jsonResponse({ ok: false, error: "session_invalid" }, 401);

    return jsonResponse({
      ok: true,
      service: {
        plan: "architect_audit",
        planLabel: "Architect + Audit",
        status: "active",
        statusLabel: "Active · project coordination",
        activatedAt: Number(order.reviewed_at),
        expiresAt: null,
        customerName: order.customer_name,
        projectStatus: "Awaiting kickoff scheduling",
        milestoneLimit: 4,
        includedDeliverables: [
          "Four milestone specifications for one project",
          "Senior architect workplan and technical review",
          "Custom n8n/backend setup and API contract",
          "Application security and bug audit",
          "One-to-one technical handoff"
        ],
        orderReference: "SL-" + String(order.id).slice(0, 8).toUpperCase()
      }
    });
  } catch {
    return jsonResponse({ ok: false, error: "service_session_unavailable" }, 503);
  }
}
