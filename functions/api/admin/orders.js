import { isAdminAuthenticated, jsonResponse } from "../../_shared/payment-admin.js";

export async function onRequestGet({ request, env }) {
  if (!await isAdminAuthenticated(request, env)) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  if (!env.PRO_ACCESS_DB) return jsonResponse({ ok: false, error: "database_unavailable" }, 503);

  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "all";
  if (!["all", "pending", "approved", "rejected"].includes(status)) {
    return jsonResponse({ ok: false, error: "invalid_filter" }, 400);
  }

  try {
    const statement = status === "all"
      ? env.PRO_ACCESS_DB.prepare(
          "SELECT id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, payment_method, transaction_ref, status, delivery_status, email_error, created_at, reviewed_at, updated_at " +
          "FROM payment_orders ORDER BY created_at DESC LIMIT 200"
        )
      : env.PRO_ACCESS_DB.prepare(
          "SELECT id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, payment_method, transaction_ref, status, delivery_status, email_error, created_at, reviewed_at, updated_at " +
          "FROM payment_orders WHERE status = ? ORDER BY created_at DESC LIMIT 200"
        ).bind(status);
    const result = await statement.all();
    return jsonResponse({ ok: true, orders: result.results || [] });
  } catch {
    return jsonResponse({ ok: false, error: "database_unavailable" }, 503);
  }
}
