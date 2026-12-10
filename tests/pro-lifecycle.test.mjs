import test from "node:test";
import assert from "node:assert/strict";
import { processProExpiryNotifications } from "../functions/_shared/pro-lifecycle.js";
import expiryCron from "../workers/pro-expiry-cron.js";
import { onRequestPost as runExpiryEndpoint } from "../functions/api/internal/pro-expiry-notifications.js";

function fakeDb(reminders, expirations) {
  const rows = { reminder: reminders, expiry: expirations };
  return {
    rows,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async all() {
              if (sql.includes("expiry_reminder_status")) {
                return { results: rows.reminder.filter(row => ["not_sent", "failed"].includes(row.expiry_reminder_status)) };
              }
              if (sql.includes("expiry_email_status")) {
                return { results: rows.expiry.filter(row => ["not_sent", "failed"].includes(row.expiry_email_status)) };
              }
              throw new Error("Unexpected D1 all query: " + sql);
            },
            async first() {
              const isReminder = sql.includes("expiry_reminder_status");
              const kind = isReminder ? "reminder" : "expiry";
              const row = rows[kind].find(item => item.id === params[1]);
              if (!row || row[isReminder ? "expiry_reminder_sent_at" : "expiry_email_sent_at"]) return null;
              row[isReminder ? "expiry_reminder_status" : "expiry_email_status"] = "sending";
              row[isReminder ? "expiry_reminder_attempted_at" : "expiry_email_attempted_at"] = params[0];
              return { id: row.id };
            },
            async run() {
              const isReminder = sql.includes("expiry_reminder_status");
              const kind = isReminder ? "reminder" : "expiry";
              const row = rows[kind].find(item => item.id === params[params.length - 1]);
              if (!row) return { meta: { changes: 0 } };
              const statusKey = isReminder ? "expiry_reminder_status" : "expiry_email_status";
              const sentKey = isReminder ? "expiry_reminder_sent_at" : "expiry_email_sent_at";
              const errorKey = isReminder ? "expiry_reminder_error" : "expiry_email_error";
              if (sql.includes("= 'sent'")) {
                row[statusKey] = "sent";
                row[sentKey] = params[0];
                row[errorKey] = null;
              } else {
                row[statusKey] = "failed";
                row[errorKey] = params[0];
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

const env = {
  PAYMENT_FROM_EMAIL: "owner@example.com",
  ZOHO_ACCOUNTS_BASE_URL: "https://accounts.zoho.com",
  ZOHO_MAIL_API_BASE_URL: "https://mail.zoho.com",
  ZOHO_CLIENT_ID: "1000.client-id",
  ZOHO_CLIENT_SECRET: "test-client-secret",
  ZOHO_REFRESH_TOKEN: "1000.refresh.token"
};

test("Pro expiry processor sends one reminder and one expiry email, then remains idempotent", async () => {
  const now = 1_800_000_000;
  const reminders = [{
    id: "reminder-code",
    customer_name: "Reminder Customer",
    customer_email: "reminder@example.com",
    entitlement_expires_at: now + 2 * 86400,
    expiry_reminder_status: "not_sent",
    expiry_reminder_sent_at: null,
    expiry_reminder_attempted_at: null,
    expiry_reminder_error: null
  }];
  const expirations = [{
    id: "expired-code",
    customer_name: "Expired Customer",
    customer_email: "expired@example.com",
    entitlement_expires_at: now - 60,
    expiry_email_status: "not_sent",
    expiry_email_sent_at: null,
    expiry_email_attempted_at: null,
    expiry_email_error: null
  }];
  const db = fakeDb(reminders, expirations);
  const previousFetch = globalThis.fetch;
  const sentMessages = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "test-access-token" }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/api/accounts") {
      return new Response(JSON.stringify({
        status: { code: 200 },
        data: [{ accountId: "account-1", primaryEmailAddress: "owner@example.com", enabled: true }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (parsed.pathname === "/api/accounts/account-1/messages") {
      sentMessages.push(JSON.parse(options.body));
      return new Response(JSON.stringify({
        status: { code: 200 },
        data: { messageId: "msg-" + sentMessages.length }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("Unexpected fetch URL: " + parsed.toString());
  };

  try {
    const result = await processProExpiryNotifications({ ...env, PRO_ACCESS_DB: db }, now);
    assert.deepEqual(result.reminders, { sent: 1, failed: 0, skipped: 0 });
    assert.deepEqual(result.expirations, { sent: 1, failed: 0, skipped: 0 });
    assert.equal(reminders[0].expiry_reminder_status, "sent");
    assert.equal(expirations[0].expiry_email_status, "sent");
    assert.equal(sentMessages.length, 2);
    assert.equal(sentMessages[0].toAddress, "reminder@example.com");
    assert.match(sentMessages[0].subject, /expires soon/i);
    assert.equal(sentMessages[1].toAddress, "expired@example.com");
    assert.match(sentMessages[1].subject, /expired/i);

    const secondRun = await processProExpiryNotifications({ ...env, PRO_ACCESS_DB: db }, now + 3600);
    assert.equal(secondRun.reminders.sent, 0);
    assert.equal(secondRun.expirations.sent, 0);
    assert.equal(sentMessages.length, 2);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Pro expiry processor requires the production D1 binding", async () => {
  await assert.rejects(() => processProExpiryNotifications({}), /PRO_ACCESS_DB/);
});


test("hourly Cron Worker calls the authenticated Pages expiry endpoint", async () => {
  const previousFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  };
  try {
    await expiryCron.scheduled({ cron: "0 * * * *" }, {
      APP_URL: "https://stitchlabai.space/",
      PRO_EXPIRY_CRON_SECRET: "cron-secret"
    });
    assert.equal(captured.url, "https://stitchlabai.space/api/internal/pro-expiry-notifications");
    assert.equal(captured.options.method, "POST");
    assert.equal(captured.options.headers.Authorization, "Bearer cron-secret");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("expiry endpoint refuses requests without the shared Cron secret", async () => {
  let called = false;
  const request = new Request("https://stitchlabai.space/api/internal/pro-expiry-notifications", {
    method: "POST"
  });
  const response = await runExpiryEndpoint({
    request,
    env: {
      PRO_EXPIRY_CRON_SECRET: "configured-secret",
      PRO_ACCESS_DB: { prepare() { called = true; throw new Error("must not run"); } }
    }
  });
  assert.equal(response.status, 401);
  assert.equal(called, false);
});
