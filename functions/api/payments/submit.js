import { rateLimitExceeded } from "../../_shared/pro-access.js";
import { isSameOrigin, jsonResponse } from "../../_shared/payment-admin.js";
import { sendPaymentOrderNotificationEmail } from "../../_shared/payment-email.js";

function clean(value, maxLength) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: "origin_not_allowed" }, 403);
  if (!env.PRO_ACCESS_DB) return jsonResponse({ ok: false, error: "service_unavailable" }, 503);
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 8192) return jsonResponse({ ok: false, error: "request_too_large" }, 413);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return jsonResponse({ ok: false, error: "request_too_large" }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: "invalid_request" }, 400);
  }

  try {
    if (await rateLimitExceeded(request, env, "payment-submit")) {
      return jsonResponse({ ok: false, error: "rate_limited", message: "Too many submissions. Please try again later." }, 429);
    }

    const name = clean(body.name, 100);
    const email = clean(body.email, 254).toLowerCase();
    const whatsapp = clean(body.whatsapp, 40);
    const transactionRef = clean(body.transaction_ref, 160);
    const planLabel = clean(body.plan, 120);
    const paymentRegion = clean(body.payment_region, 100);

    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
        transactionRef.length < 3 || !planLabel || !paymentRegion) {
      return jsonResponse({ ok: false, error: "invalid_fields", message: "Enter your name, valid email, payment reference and payment method." }, 400);
    }

    const plans = {
      "Pro Studio Pass ($20 / PKR 5,600 mo)": {
        key: "pro_studio_pass",
        label: "Pro Studio Pass ($20 / PKR 5,600 mo)"
      },
      "Architect + Vibe-Code Audit ($249 / PKR 69,000)": {
        key: "architect_audit",
        label: "Architect + Vibe-Code Audit ($249 / PKR 69,000)"
      }
    };
    const selectedPlan = plans[planLabel];
    if (!selectedPlan) return jsonResponse({ ok: false, error: "invalid_plan" }, 400);

    const paymentMethods = {
      "Pakistan (JazzCash / U-Paisa 03358074323)": "jazzcash_upaisa",
      "International (Payoneer USD Link)": "payoneer"
    };
    const paymentMethod = paymentMethods[paymentRegion];
    if (!paymentMethod) return jsonResponse({ ok: false, error: "invalid_payment_method" }, 400);

    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    await env.PRO_ACCESS_DB.batch([
      env.PRO_ACCESS_DB.prepare(
        "INSERT INTO payment_orders (id, customer_name, customer_email, customer_whatsapp, plan_key, plan_label, payment_method, transaction_ref, status, delivery_status, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'not_issued', ?, ?)"
      ).bind(id, name, email, whatsapp || null, selectedPlan.key, selectedPlan.label, paymentMethod, transactionRef, now, now),
      env.PRO_ACCESS_DB.prepare(
        "INSERT INTO payment_order_events (id, order_id, event_type, created_at) VALUES (?, ?, 'payment_submitted', ?)"
      ).bind(crypto.randomUUID(), id, now)
    ]);

    const reference = "SL-" + id.slice(0, 8).toUpperCase();
    try {
      const messageId = await sendPaymentOrderNotificationEmail(env, {
        reference,
        customer_name: name,
        customer_email: email,
        customer_whatsapp: whatsapp,
        plan_label: selectedPlan.label,
        plan_key: selectedPlan.key,
        payment_method: paymentMethod,
        transaction_ref: transactionRef,
        created_at: now
      });
      console.info("Payment admin notification sent", { reference, messageId });
    } catch (notificationError) {
      console.error("Payment admin notification failed", {
        reference,
        error: notificationError instanceof Error ? notificationError.message : String(notificationError)
      });
    }

    return jsonResponse({
      ok: true,
      orderId: id,
      reference,
      status: "pending",
      message: "Payment details received. Access is issued after manual payment verification."
    }, 201);
  } catch {
    return jsonResponse({ ok: false, error: "service_unavailable", message: "We could not record your payment request. Please retry or contact StitchLab AI support." }, 503);
  }
}
