import { clearAdminCookie, isAdminAuthenticated, isSameOrigin, jsonResponse } from "../../_shared/payment-admin.js";

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  if (!await isAdminAuthenticated(request, env)) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": clearAdminCookie()
    }
  });
}
