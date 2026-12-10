import { hashAccessCode } from "../../../../_shared/pro-access.js";
import {
  decryptProCode,
  encryptProCode,
  isAdminAuthenticated,
  isSameOrigin,
  jsonResponse
} from "../../../../_shared/payment-admin.js";
import { sendAuditActivationEmail, sendProAccessEmail, sendProActivationEmail } from "../../../../_shared/payment-email.js";

function makeAccessCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("").toUpperCase();
  return "SLP-" + hex;
}

function makeOpaqueToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashOpaqueToken(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sendAuditLink(env, order, token) {
  const now = Math.floor(Date.now() / 1000);
  await env.PRO_ACCESS_DB.prepare(
    "UPDATE payment_orders SET service_email_status = 'sending', service_email_error = NULL, updated_at = ? WHERE id = ?"
  ).bind(now, order.id).run();
  try {
    await sendAuditActivationEmail(env, { ...order, reviewed_at: order.reviewed_at || now }, token);
    await env.PRO_ACCESS_DB.prepare(
      "UPDATE payment_orders SET service_email_status = 'sent', service_email_sent_at = ?, service_email_error = NULL, updated_at = ? WHERE id = ?"
    ).bind(now, now, order.id).run();
    return { sent: true };
  } catch (error) {
    const message = String(error && error.message ? error.message : "Project activation email failed").slice(0, 240);
    await env.PRO_ACCESS_DB.prepare(
      "UPDATE payment_orders SET service_email_status = 'failed', service_email_error = ?, updated_at = ? WHERE id = ?"
    ).bind(message, now, order.id).run();
    return { sent: false, message };
  }
}

async function sendOrderCode(env, order, code, reuseAttemptId = null) {
  const attemptId = reuseAttemptId || crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  await env.PRO_ACCESS_DB.prepare(
    "UPDATE payment_orders SET delivery_status = 'sending', email_attempt_id = ?, email_error = NULL, updated_at = ? WHERE id = ? AND status = 'approved'"
  ).bind(attemptId, now, order.id).run();

  let providerId;
  try {
    providerId = await sendProAccessEmail(env, order, code, "workplan-pro-" + order.id + "-" + attemptId);
  } catch (error) {
    const safeMessage = String(error && error.message ? error.message : "Email provider error").slice(0, 300);
    await env.PRO_ACCESS_DB.batch([
      env.PRO_ACCESS_DB.prepare(
        "UPDATE payment_orders SET delivery_status = 'failed', email_error = ?, updated_at = ? WHERE id = ? AND email_attempt_id = ?"
      ).bind(safeMessage, Math.floor(Date.now() / 1000), order.id, attemptId),
      env.PRO_ACCESS_DB.prepare(
        "INSERT INTO payment_order_events (id, order_id, event_type, created_at) VALUES (?, ?, 'access_code_email_failed', ?)"
      ).bind(crypto.randomUUID(), order.id, Math.floor(Date.now() / 1000))
    ]);
    return { sent: false, message: safeMessage };
  }

  try {
    await env.PRO_ACCESS_DB.batch([
      env.PRO_ACCESS_DB.prepare(
        "UPDATE payment_orders SET delivery_status = 'sent', email_provider_id = ?, email_error = NULL, updated_at = ? WHERE id = ? AND email_attempt_id = ?"
      ).bind(providerId, Math.floor(Date.now() / 1000), order.id, attemptId),
      env.PRO_ACCESS_DB.prepare(
        "INSERT INTO payment_order_events (id, order_id, event_type, created_at) VALUES (?, ?, 'access_code_email_sent', ?)"
      ).bind(crypto.randomUUID(), order.id, Math.floor(Date.now() / 1000))
    ]);
  } catch {
    // The provider accepted this idempotent attempt; keep its attempt ID for a safe retry.
    return { sent: false, message: "Email provider accepted the message, but the delivery status could not be saved. Refresh and retry safely." };
  }
  return { sent: true };
}

export async function onRequestPost({ request, env, params }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  if (!await isAdminAuthenticated(request, env)) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  if (!env.PRO_ACCESS_DB) return jsonResponse({ ok: false, error: "database_unavailable" }, 503);

  const orderId = String(params.orderId || "");
  const action = String(params.action || "");
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !["approve", "reject", "resend", "service-link", "activation-email"].includes(action)) {
    return jsonResponse({ ok: false, error: "invalid_action" }, 400);
  }

  try {
    const order = await env.PRO_ACCESS_DB.prepare(
      "SELECT * FROM payment_orders WHERE id = ? LIMIT 1"
    ).bind(orderId).first();
    if (!order) return jsonResponse({ ok: false, error: "not_found" }, 404);

    const now = Math.floor(Date.now() / 1000);

    if (action === "activation-email") {
      if (order.status !== "approved" || order.plan_key !== "pro_studio_pass" || !order.pro_code_id) {
        return jsonResponse({ ok: false, error: "activation_email_not_available" }, 409);
      }
      const details = await env.PRO_ACCESS_DB.prepare(
        "SELECT o.id, o.customer_name, o.customer_email, c.redeemed_at AS activated_at, " +
        "c.entitlement_expires_at AS expires_at FROM payment_orders o " +
        "JOIN pro_access_codes c ON c.id = o.pro_code_id " +
        "WHERE o.id = ? AND c.redeemed_at IS NOT NULL AND c.entitlement_expires_at IS NOT NULL LIMIT 1"
      ).bind(orderId).first();
      if (!details) return jsonResponse({ ok: false, error: "plan_not_activated_yet" }, 409);
      await env.PRO_ACCESS_DB.prepare(
        "UPDATE payment_orders SET activation_email_status = 'sending', activation_email_error = NULL, updated_at = ? WHERE id = ?"
      ).bind(now, orderId).run();
      try {
        await sendProActivationEmail(env, details);
        await env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET activation_email_status = 'sent', activation_email_sent_at = ?, activation_email_error = NULL, updated_at = ? WHERE id = ?"
        ).bind(now, now, orderId).run();
        return jsonResponse({ ok: true, emailSent: true, message: "Pro activation confirmation email sent again." });
      } catch (error) {
        const message = String(error && error.message ? error.message : "Activation email failed").slice(0, 240);
        await env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET activation_email_status = 'failed', activation_email_error = ?, updated_at = ? WHERE id = ?"
        ).bind(message, now, orderId).run();
        return jsonResponse({ ok: false, emailSent: false, error: "activation_email_failed", message }, 502);
      }
    }

    if (action === "service-link") {
      if (order.status !== "approved" || order.plan_key !== "architect_audit") {
        return jsonResponse({ ok: false, error: "service_link_not_available" }, 409);
      }
      const serviceToken = makeOpaqueToken();
      const serviceTokenHash = await hashOpaqueToken(serviceToken);
      const expires = now + 14 * 24 * 60 * 60;
      await env.PRO_ACCESS_DB.prepare(
        "UPDATE payment_orders SET service_access_token_hash = ?, service_access_token_expires_at = ?, " +
        "service_access_token_used_at = NULL, service_email_status = 'not_sent', service_email_sent_at = NULL, service_email_error = NULL, updated_at = ? " +
        "WHERE id = ? AND status = 'approved' AND plan_key = 'architect_audit'"
      ).bind(serviceTokenHash, expires, now, orderId).run();
      const refreshed = { ...order, reviewed_at: order.reviewed_at || now };
      const delivery = await sendAuditLink(env, refreshed, serviceToken);
      return jsonResponse({
        ok: true,
        emailSent: delivery.sent,
        message: delivery.sent ? "A fresh secure Architect + Audit project link was emailed." : "The project link was created, but email delivery failed. Retry the project link after checking Zoho."
      });
    }

    if (action === "reject") {
      if (order.status !== "pending") return jsonResponse({ ok: false, error: "order_not_pending" }, 409);
      const result = await env.PRO_ACCESS_DB.batch([
        env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET status = 'rejected', reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
        ).bind(now, now, orderId),
        env.PRO_ACCESS_DB.prepare(
          "INSERT INTO payment_order_events (id, order_id, event_type, created_at) SELECT ?, ?, 'payment_rejected', ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id = ? AND status = 'rejected')"
        ).bind(crypto.randomUUID(), orderId, now, orderId)
      ]);
      if (!result[0].meta || result[0].meta.changes !== 1) return jsonResponse({ ok: false, error: "order_changed" }, 409);
      return jsonResponse({ ok: true, status: "rejected" });
    }

    if (action === "approve") {
      if (order.status !== "pending") return jsonResponse({ ok: false, error: "order_not_pending" }, 409);

      if (order.plan_key === "architect_audit") {
        const serviceToken = makeOpaqueToken();
        const serviceTokenHash = await hashOpaqueToken(serviceToken);
        const serviceTokenExpiresAt = now + 14 * 24 * 60 * 60;
        const result = await env.PRO_ACCESS_DB.batch([
          env.PRO_ACCESS_DB.prepare(
            "UPDATE payment_orders SET status = 'approved', delivery_status = 'not_required', reviewed_at = ?, " +
            "service_access_token_hash = ?, service_access_token_expires_at = ?, service_access_token_used_at = NULL, " +
            "service_email_status = 'not_sent', service_email_error = NULL, updated_at = ? " +
            "WHERE id = ? AND status = 'pending' AND plan_key = 'architect_audit'"
          ).bind(now, serviceTokenHash, serviceTokenExpiresAt, now, orderId),
          env.PRO_ACCESS_DB.prepare(
            "INSERT INTO payment_order_events (id, order_id, event_type, created_at) SELECT ?, ?, 'architect_payment_approved', ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id = ? AND status = 'approved')"
          ).bind(crypto.randomUUID(), orderId, now, orderId)
        ]);
        if (!result[0].meta || result[0].meta.changes !== 1) return jsonResponse({ ok: false, error: "order_changed" }, 409);
        const delivery = await sendAuditLink(env, { ...order, reviewed_at: now }, serviceToken);
        return jsonResponse({
          ok: true,
          status: "approved",
          emailSent: delivery.sent,
          message: delivery.sent
            ? "Payment verified. Architect + Audit is activated; the secure project card link was emailed. No Pro code was issued."
            : "Payment verified and Architect + Audit is activated, but its project-link email failed. Use Resend project link."
        });
      }

      if (!env.PRO_TOKEN_SECRET || env.PRO_TOKEN_SECRET.length < 32) {
        return jsonResponse({ ok: false, error: "pro_not_configured" }, 503);
      }

      const code = makeAccessCode();
      const codeHash = await hashAccessCode(code);
      const codeId = crypto.randomUUID();
      const encryptedCode = await encryptProCode(env.PRO_TOKEN_SECRET, code);
      const activationExpiresAt = now + 90 * 24 * 60 * 60;

      const result = await env.PRO_ACCESS_DB.batch([
        env.PRO_ACCESS_DB.prepare(
          "UPDATE payment_orders SET status = 'approved', delivery_status = 'pending', pro_code_id = ?, encrypted_access_code = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND pro_code_id IS NULL"
        ).bind(codeId, encryptedCode, now, now, orderId),
        env.PRO_ACCESS_DB.prepare(
          "INSERT INTO pro_access_codes (id, code_hash, plan, created_at, activation_expires_at) " +
          "SELECT ?, ?, 'pro_studio_pass', ?, ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id = ? AND status = 'approved' AND pro_code_id = ?)"
        ).bind(codeId, codeHash, now, activationExpiresAt, orderId, codeId),
        env.PRO_ACCESS_DB.prepare(
          "INSERT INTO payment_order_events (id, order_id, event_type, created_at) " +
          "SELECT ?, ?, 'payment_approved_code_issued', ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id = ? AND pro_code_id = ?)"
        ).bind(crypto.randomUUID(), orderId, now, orderId, codeId)
      ]);
      if (!result[0].meta || result[0].meta.changes !== 1 || !result[1].meta || result[1].meta.changes !== 1) {
        return jsonResponse({ ok: false, error: "order_changed" }, 409);
      }

      const updatedOrder = await env.PRO_ACCESS_DB.prepare(
        "SELECT id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, pro_code_id FROM payment_orders WHERE id = ?"
      ).bind(orderId).first();
      const delivery = await sendOrderCode(env, updatedOrder, code);
      return jsonResponse({
        ok: true,
        status: "approved",
        emailSent: delivery.sent,
        message: delivery.sent
          ? "Payment approved. The Pro access code was emailed to the customer."
          : "Payment approved and code issued, but email delivery failed. Fix email settings and use Retry email."
      });
    }

    if (order.status !== "approved" || order.plan_key !== "pro_studio_pass" ||
        !order.pro_code_id || !order.encrypted_access_code) {
      return jsonResponse({ ok: false, error: "no_resendable_code" }, 409);
    }

    const code = await decryptProCode(env.PRO_TOKEN_SECRET, order.encrypted_access_code);
    const reuseAttemptId = ["sending", "failed"].includes(order.delivery_status) ? order.email_attempt_id : null;
    const delivery = await sendOrderCode(env, order, code, reuseAttemptId);
    return jsonResponse({
      ok: true,
      emailSent: delivery.sent,
      message: delivery.sent ? "The existing Pro access code was emailed again." : "Email retry failed. Check the provider settings and try again."
    });
  } catch {
    return jsonResponse({ ok: false, error: "action_failed", message: "The payment action could not be completed. Refresh the order and retry." }, 503);
  }
}
