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
          "SELECT payment_orders.id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, payment_method, transaction_ref, status, delivery_status, email_error, payment_orders.created_at, payment_orders.reviewed_at, payment_orders.updated_at, pro_access_codes.redeemed_at AS activated_at, pro_access_codes.entitlement_expires_at AS expires_at, pro_access_codes.revoked_at AS revoked_at, pro_access_codes.expiry_reminder_status, pro_access_codes.expiry_reminder_sent_at, pro_access_codes.expiry_reminder_error, pro_access_codes.expiry_email_status, pro_access_codes.expiry_email_sent_at, pro_access_codes.expiry_email_error, activation_email_status, activation_email_sent_at, activation_email_error, service_email_status, service_email_sent_at, service_email_error " +
          "FROM payment_orders LEFT JOIN pro_access_codes ON pro_access_codes.id = payment_orders.pro_code_id ORDER BY payment_orders.created_at DESC LIMIT 200"
        )
      : env.PRO_ACCESS_DB.prepare(
          "SELECT payment_orders.id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, payment_method, transaction_ref, status, delivery_status, email_error, payment_orders.created_at, payment_orders.reviewed_at, payment_orders.updated_at, pro_access_codes.redeemed_at AS activated_at, pro_access_codes.entitlement_expires_at AS expires_at, pro_access_codes.expiry_reminder_status, pro_access_codes.expiry_reminder_sent_at, pro_access_codes.expiry_reminder_error, pro_access_codes.expiry_email_status, pro_access_codes.expiry_email_sent_at, pro_access_codes.expiry_email_error, activation_email_status, activation_email_sent_at, activation_email_error, service_email_status, service_email_sent_at, service_email_error " +
          "FROM payment_orders LEFT JOIN pro_access_codes ON pro_access_codes.id = payment_orders.pro_code_id WHERE payment_orders.status = ? ORDER BY payment_orders.created_at DESC LIMIT 200"
        ).bind(status);
    const result = await statement.all();
    return jsonResponse({ ok: true, orders: result.results || [] });
  } catch {
    return jsonResponse({ ok: false, error: "database_unavailable" }, 503);
  }
}
