import test from "node:test";
import assert from "node:assert/strict";
import { createAdminCookie } from "../functions/_shared/payment-admin.js";
import { sendProAccessEmail } from "../functions/_shared/payment-email.js";
import {
  makeZohoRefreshRequest,
  onRequestPost
} from "../functions/api/admin/zoho-diagnostics.js";

const adminSecret = "diagnostic-admin-secret-".repeat(4);
const credentials = {
  ZOHO_ACCOUNTS_BASE_URL: "https://accounts.zoho.com",
  ZOHO_MAIL_API_BASE_URL: "https://mail.zoho.com",
  PAYMENT_FROM_EMAIL: "owner@example.com",
  ZOHO_CLIENT_ID: "1000.client-id-example",
  ZOHO_CLIENT_SECRET: "client-secret-example-value",
  ZOHO_REFRESH_TOKEN: "1000.refresh-token-example.value"
};
const adminEnv = { ...credentials, PAYMENT_ADMIN_SECRET: adminSecret };

async function request(body, overrides = {}) {
  const cookie = await createAdminCookie(adminEnv);
  return new Request("https://stitchlabai.space/api/admin/zoho-diagnostics", {
    method: "POST",
    headers: {
      Origin: "https://stitchlabai.space",
      Cookie: cookie.split(";")[0],
      "Content-Type": "application/json",
      ...overrides.headers
    },
    body: JSON.stringify(body)
  });
}

function fakeD1() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (sql.includes("INSERT INTO payment_order_events")) {
                if (sql.includes("SELECT") && sql.includes("COUNT(*)")) {
                  const eventType = values[4] || values[2];
                  const cutoff = Number(values[5] || 0);
                  const limit = Number((sql.match(/<\\s*(\\d+)/) || [])[1] || 1);
                  const count = rows.filter(row => row.event_type === eventType && row.created_at > cutoff).length;
                  if (count >= limit) return { meta: { changes: 0 } };
                }
                rows.push({
                  id: values[0],
                  order_id: values[1],
                  event_type: values[2],
                  created_at: values[3]
                });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 1 } };
            },
            async first() {
              if (sql.includes("SELECT created_at FROM payment_order_events")) {
                return rows
                  .filter(row => row.event_type === values[0] && row.created_at >= values[1])
                  .sort((a, b) => b.created_at - a.created_at)[0] || null;
              }
              return null;
            }
          };
        }
      };
    }
  };
}

test("Zoho diagnostic rejects cross-origin and unauthenticated requests before making network calls", async () => {
  const previousFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("network should not run"); };
  try {
    const crossOrigin = new Request("https://stitchlabai.space/api/admin/zoho-diagnostics", {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
      body: "{}"
    });
    assert.equal((await onRequestPost({ request: crossOrigin, env: adminEnv })).status, 403);
    const unauthenticated = new Request("https://stitchlabai.space/api/admin/zoho-diagnostics", {
      method: "POST",
      headers: { Origin: "https://stitchlabai.space", "Content-Type": "application/json" },
      body: "{}"
    });
    assert.equal((await onRequestPost({ request: unauthenticated, env: adminEnv })).status, 401);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("shape mode makes no Zoho request and never returns secret values", async () => {
  const previousFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("unexpected"); };
  try {
    const response = await onRequestPost({ request: await request({ mode: "shape" }), env: adminEnv });
    const result = await response.json();
    const serialized = JSON.stringify(result);
    assert.equal(response.status, 200);
    assert.equal(result.secrets.allPresent, true);
    assert.equal(result.secrets.allDistinct, true);
    assert.equal(called, false);
    for (const value of [credentials.ZOHO_CLIENT_ID, credentials.ZOHO_CLIENT_SECRET, credentials.ZOHO_REFRESH_TOKEN]) {
      assert.equal(serialized.includes(value), false);
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("control mode uses fake credentials and sends a descriptive User-Agent", async () => {
  const previousFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({ error: "invalid_client" }), {
      status: 400,
      headers: { "Content-Type": "application/json", "X-Zoho-Request-Id": "request-123" }
    });
  };
  try {
    const response = await onRequestPost({ request: await request({ mode: "control" }), env: adminEnv });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.outcome.classification, "json_oauth_error");
    assert.equal(result.request.credentialSource, "fake_control_values");
    assert.match(captured.options.headers["User-Agent"], /StitchLabAI-MailDiagnostic/);
    const body = new URLSearchParams(captured.options.body);
    assert.notEqual(body.get("client_id"), credentials.ZOHO_CLIENT_ID);
    assert.notEqual(body.get("client_secret"), credentials.ZOHO_CLIENT_SECRET);
    assert.notEqual(body.get("refresh_token"), credentials.ZOHO_REFRESH_TOKEN);
    assert.equal(body.get("grant_type"), "refresh_token");
    assert.equal(result.response.headers["x-zoho-request-id"], "request-123");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("real mode requires explicit confirmation, is D1 rate-limited, and never returns the token", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({
      access_token: "ACCESS_TOKEN_SENTINEL_DO_NOT_RETURN",
      token_type: "Bearer",
      expires_in: 3600
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const notConfirmed = await onRequestPost({
      request: await request({ mode: "real" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    assert.equal(notConfirmed.status, 400);

    const response = await onRequestPost({
      request: await request({ mode: "real", confirm: "SEND_ONE_REFRESH" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.outcome.classification, "token_issued");
    assert.equal(result.outcome.tokensMintedByThisCall, 1);
    assert.equal(result.baselineComparisonAllowed, true);
    assert.match(captured.options.headers["User-Agent"], /StitchLabAI-MailDiagnostic/);
    assert.equal(JSON.stringify(result).includes("ACCESS_TOKEN_SENTINEL_DO_NOT_RETURN"), false);
    assert.equal(JSON.stringify(result).includes(credentials.ZOHO_CLIENT_SECRET), false);
    assert.equal(db.rows.filter(row => row.event_type === "internal_zoho_diag_refresh_attempt").length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("baseline mode is refused until a recent with-UA refresh succeeds", async () => {
  const db = fakeD1();
  const previousFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("must not run"); };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "real", variant: "baseline", confirm: "SEND_ONE_REFRESH" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "baseline_requires_recent_user_agent_success");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("diagnostic request construction matches production Zoho refresh request except for User-Agent", async () => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.toString(), options });
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "access-token-for-test" }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/api/accounts") {
      return new Response(JSON.stringify({
        status: { code: 200 },
        data: [{ accountId: "account-1", primaryEmailAddress: "owner@example.com", enabled: true }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({
      status: { code: 200 },
      data: { messageId: "message-1" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    await sendProAccessEmail(credentials, {
      id: "order-1",
      customer_name: "Test",
      customer_email: "buyer@example.com"
    }, "SLP-test-code", "test-attempt");

    assert.equal(calls.length, 3);
    const production = calls[0];
    const diagnosticBaseline = makeZohoRefreshRequest("https://accounts.zoho.com", {
      client_id: credentials.ZOHO_CLIENT_ID,
      client_secret: credentials.ZOHO_CLIENT_SECRET,
      refresh_token: credentials.ZOHO_REFRESH_TOKEN
    }, false);
    const diagnosticWithUa = makeZohoRefreshRequest("https://accounts.zoho.com", {
      client_id: credentials.ZOHO_CLIENT_ID,
      client_secret: credentials.ZOHO_CLIENT_SECRET,
      refresh_token: credentials.ZOHO_REFRESH_TOKEN
    }, true);

    assert.equal(production.url, diagnosticBaseline.endpoint);
    assert.equal(production.options.method, diagnosticBaseline.options.method);
    assert.deepEqual(production.options.headers, diagnosticBaseline.options.headers);
    assert.equal(production.options.body, diagnosticBaseline.options.body);

    assert.equal(diagnosticWithUa.endpoint, diagnosticBaseline.endpoint);
    assert.equal(diagnosticWithUa.options.method, diagnosticBaseline.options.method);
    assert.deepEqual(
      Object.fromEntries(Object.entries(diagnosticWithUa.options.headers).filter(([key]) => key !== "User-Agent")),
      diagnosticBaseline.options.headers
    );
    assert.equal(diagnosticWithUa.options.body, diagnosticBaseline.options.body);
    assert.ok(diagnosticWithUa.options.headers["User-Agent"]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("HTML diagnostic summary redacts configured secrets and returns only a short excerpt", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  globalThis.fetch = async () => new Response(
    "<html><head><title>Bad request</title></head><body>" +
    credentials.ZOHO_CLIENT_SECRET + " " + credentials.ZOHO_REFRESH_TOKEN +
    "<script>secret-script-content</script></body></html>",
    { status: 400, headers: { "Content-Type": "text/html;charset=UTF-8", Server: "Zoho" } }
  );
  try {
    const response = await onRequestPost({
      request: await request({ mode: "real", confirm: "SEND_ONE_REFRESH" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    const result = await response.json();
    const serialized = JSON.stringify(result);
    assert.equal(result.outcome.classification, "html_error_page");
    assert.equal(result.response.htmlTitle, "Bad request");
    assert.equal(serialized.includes(credentials.ZOHO_CLIENT_SECRET), false);
    assert.equal(serialized.includes(credentials.ZOHO_REFRESH_TOKEN), false);
    assert.equal(serialized.includes("secret-script-content"), false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("real refresh is blocked when the durable ten-minute D1 budget is exhausted", async () => {
  const previousFetch = globalThis.fetch;
  let called = false;
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async run() { return { meta: { changes: 0 } }; }
          };
        }
      };
    }
  };
  globalThis.fetch = async () => { called = true; throw new Error("Zoho request must be blocked"); };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "real", confirm: "SEND_ONE_REFRESH" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error, "three_refreshes_per_ten_minutes_limit");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("mail self-test refreshes OAuth, finds only the configured mailbox, and sends only to that same address", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.toString(), options });
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({
        access_token: "ACCESS_TOKEN_SELF_TEST_SENTINEL",
        token_type: "Bearer",
        expires_in: 3600
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (parsed.pathname === "/api/accounts") {
      return new Response(JSON.stringify({
        status: { code: 200 },
        data: [{ accountId: "account-1", primaryEmailAddress: "owner@example.com", enabled: true }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({
      status: { code: 200 },
      data: { messageId: "self-test-message-1" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "mail_test", confirm: "SEND_ONE_SELF_TEST" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    assert.deepEqual(result.mailTest, {
      ok: true,
      stage: "complete",
      accountFound: true,
      testEmailAccepted: true,
      recipient: "owner@example.com"
    });
    assert.equal(calls.length, 3);
    assert.equal(calls[0].options.method, "POST");
    assert.equal(calls[0].options.headers["User-Agent"], undefined);
    assert.equal(calls[1].options.method, "GET");
    assert.equal(calls[1].options.headers.Authorization, "Zoho-oauthtoken ACCESS_TOKEN_SELF_TEST_SENTINEL");
    assert.equal(calls[2].options.method, "POST");
    const message = JSON.parse(calls[2].options.body);
    assert.equal(message.fromAddress, "owner@example.com");
    assert.equal(message.toAddress, "owner@example.com");
    assert.match(message.subject, /connection test/);
    assert.doesNotMatch(message.content, /SLP-[A-F0-9]{20,}/i);
    assert.equal(JSON.stringify(result).includes("ACCESS_TOKEN_SELF_TEST_SENTINEL"), false);
    assert.equal(JSON.stringify(result).includes(credentials.ZOHO_CLIENT_SECRET), false);
    assert.equal(db.rows.filter(row => row.event_type === "internal_zoho_diag_self_test_attempt").length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("owner notification diagnostic sends a test-only alert to the configured Gmail recipient and is rate-limited", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.toString(), options });
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "OWNER_TEST_ACCESS_TOKEN" }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/api/accounts") {
      return new Response(JSON.stringify({
        status: { code: 200 },
        data: [{ accountId: "account-1", primaryEmailAddress: "owner@example.com", enabled: true }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({
      status: { code: 200 },
      data: { messageId: "owner-test-message-1" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const env = { ...adminEnv, PRO_ACCESS_DB: db };
    const response = await onRequestPost({
      request: await request({ mode: "owner_notification_test", confirm: "SEND_ONE_OWNER_NOTIFICATION_TEST" }),
      env
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ownerNotificationTest.ok, true);
    assert.equal(result.ownerNotificationTest.emailAcceptedByZoho, true);
    assert.equal(result.ownerNotificationTest.recipient, "arslankhanwazir@gmail.com");
    assert.equal(result.ownerNotificationTest.testOnly, true);
    assert.equal(result.ownerNotificationTest.messageId, "owner-test-message-1");
    assert.equal(calls.length, 3);
    const message = JSON.parse(calls[2].options.body);
    assert.equal(message.fromAddress, "owner@example.com");
    assert.equal(message.toAddress, "arslankhanwazir@gmail.com");
    assert.match(message.subject, /SL-OWNER-NOTIFICATION-TEST/);
    assert.match(message.content, /No plan access has been issued/);
    assert.match(message.content, /not-a-customer@example\.invalid/);
    assert.equal(db.rows.filter(row => row.event_type === "internal_owner_notification_test_attempt").length, 1);

    const second = await onRequestPost({
      request: await request({ mode: "owner_notification_test", confirm: "SEND_ONE_OWNER_NOTIFICATION_TEST" }),
      env
    });
    assert.equal(second.status, 429);
    assert.equal((await second.json()).error, "one_owner_notification_test_per_ten_minutes_limit");
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("owner notification diagnostic requires explicit confirmation and never calls Zoho when unconfirmed", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("provider request must not run"); };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "owner_notification_test" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "confirmation_required");
    assert.equal(called, false);
    assert.equal(db.rows.length, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("mail self-test refuses an unconfirmed send and never makes provider requests", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("provider request must not run"); };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "mail_test" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "confirmation_required");
    assert.equal(called, false);
    assert.equal(db.rows.length, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("mail self-test stops after account lookup when the configured sender mailbox is not found", async () => {
  const previousFetch = globalThis.fetch;
  const db = fakeD1();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.toString(), options });
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "access-token" }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({
      status: { code: 200 },
      data: [{ accountId: "other-account", primaryEmailAddress: "other@example.com", enabled: true }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await onRequestPost({
      request: await request({ mode: "mail_test", confirm: "SEND_ONE_SELF_TEST" }),
      env: { ...adminEnv, PRO_ACCESS_DB: db }
    });
    const result = await response.json();
    assert.equal(response.status, 502);
    assert.equal(result.mailTest.stage, "account_lookup");
    assert.equal(result.mailTest.ok, false);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
