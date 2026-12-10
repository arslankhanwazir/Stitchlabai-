import {
  sendProExpiredEmail,
  sendProExpiryReminderEmail
} from "./payment-email.js";

function candidateQuery(kind) {
  const isReminder = kind === "reminder";
  const statusColumn = isReminder ? "expiry_reminder_status" : "expiry_email_status";
  const attemptedColumn = isReminder ? "expiry_reminder_attempted_at" : "expiry_email_attempted_at";
  const window = isReminder
    ? "c.entitlement_expires_at > ? AND c.entitlement_expires_at <= ?"
    : "c.entitlement_expires_at <= ?";
  const latest = "NOT EXISTS (" +
    "SELECT 1 FROM pro_access_codes newer " +
    "JOIN payment_orders newer_order ON newer_order.pro_code_id = newer.id " +
    "WHERE lower(newer_order.customer_email) = lower(o.customer_email) " +
    "AND newer.plan = 'pro_studio_pass' AND newer.revoked_at IS NULL " +
    "AND newer.entitlement_expires_at > c.entitlement_expires_at" +
  ")";
  return {
    sql:
      "SELECT c.id, c.entitlement_expires_at, c.redeemed_at, o.customer_name, o.customer_email " +
      "FROM pro_access_codes c JOIN payment_orders o ON o.pro_code_id = c.id " +
      "WHERE c.plan = 'pro_studio_pass' AND c.revoked_at IS NULL " +
      "AND c.redeemed_at IS NOT NULL AND " + window + " AND " + latest + " " +
      "AND (" + statusColumn + " IN ('not_sent','failed') OR " +
      "(" + statusColumn + " = 'sending' AND COALESCE(" + attemptedColumn + ", 0) < ?)) " +
      "ORDER BY c.entitlement_expires_at ASC LIMIT 4",
    statusColumn,
    attemptedColumn
  };
}

async function claimNotification(env, row, kind, now) {
  const statusColumn = kind === "reminder" ? "expiry_reminder_status" : "expiry_email_status";
  const attemptedColumn = kind === "reminder" ? "expiry_reminder_attempted_at" : "expiry_email_attempted_at";
  const sentColumn = kind === "reminder" ? "expiry_reminder_sent_at" : "expiry_email_sent_at";
  const errorColumn = kind === "reminder" ? "expiry_reminder_error" : "expiry_email_error";
  const result = await env.PRO_ACCESS_DB.prepare(
    "UPDATE pro_access_codes SET " + statusColumn + " = 'sending', " +
    attemptedColumn + " = ?, " + errorColumn + " = NULL " +
    "WHERE id = ? AND " + sentColumn + " IS NULL AND (" +
    statusColumn + " IN ('not_sent','failed') OR (" +
    statusColumn + " = 'sending' AND COALESCE(" + attemptedColumn + ", 0) < ?)) " +
    "RETURNING id"
  ).bind(now, row.id, now - 3600).first();
  return Boolean(result && result.id);
}

async function completeNotification(env, row, kind, now, error = null) {
  const statusColumn = kind === "reminder" ? "expiry_reminder_status" : "expiry_email_status";
  const sentColumn = kind === "reminder" ? "expiry_reminder_sent_at" : "expiry_email_sent_at";
  const errorColumn = kind === "reminder" ? "expiry_reminder_error" : "expiry_email_error";
  if (error) {
    await env.PRO_ACCESS_DB.prepare(
      "UPDATE pro_access_codes SET " + statusColumn + " = 'failed', " +
      errorColumn + " = ? WHERE id = ? AND " + statusColumn + " = 'sending'"
    ).bind(String(error).slice(0, 240), row.id).run();
  } else {
    await env.PRO_ACCESS_DB.prepare(
      "UPDATE pro_access_codes SET " + statusColumn + " = 'sent', " +
      sentColumn + " = ?, " + errorColumn + " = NULL WHERE id = ? AND " +
      statusColumn + " = 'sending' AND " + sentColumn + " IS NULL"
    ).bind(now, row.id).run();
  }
}

async function processKind(env, kind, now) {
  const isReminder = kind === "reminder";
  const query = candidateQuery(kind);
  const params = isReminder
    ? [now, now + 3 * 86400, now - 3600]
    : [now, now - 3600];
  const results = await env.PRO_ACCESS_DB.prepare(query.sql).bind(...params).all();
  const rows = results.results || [];
  let sent = 0, failed = 0, skipped = 0;

  for (const row of rows) {
    if (!await claimNotification(env, row, kind, now)) {
      skipped++;
      continue;
    }
    const details = {
      customer_name: row.customer_name,
      customer_email: row.customer_email,
      expires_at: Number(row.entitlement_expires_at)
    };
    try {
      if (isReminder) await sendProExpiryReminderEmail(env, details);
      else await sendProExpiredEmail(env, details);
      await completeNotification(env, row, kind, now);
      sent++;
    } catch (error) {
      await completeNotification(env, row, kind, now, error && error.message ? error.message : "Email delivery failed");
      failed++;
    }
  }
  return { sent, failed, skipped };
}

export async function processProExpiryNotifications(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.PRO_ACCESS_DB) throw new Error("PRO_ACCESS_DB D1 binding is not configured");
  const reminders = await processKind(env, "reminder", now);
  const expirations = await processKind(env, "expiry", now);
  return { reminders, expirations };
}
