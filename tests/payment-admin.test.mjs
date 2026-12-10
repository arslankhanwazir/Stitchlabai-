import test from "node:test";
import assert from "node:assert/strict";
import { createAdminCookie, decryptProCode, encryptProCode, isAdminAuthenticated, verifyAdminPassword } from "../functions/_shared/payment-admin.js";
import { sendProAccessEmail } from "../functions/_shared/payment-email.js";

const env = {
  PAYMENT_ADMIN_SECRET: "admin-secret-".repeat(6),
  PRO_TOKEN_SECRET: "pro-signing-secret-".repeat(4)
};

test("admin password is validated without exposing a client-side credential", async () => {
  assert.equal(await verifyAdminPassword(env, env.PAYMENT_ADMIN_SECRET), true);
  assert.equal(await verifyAdminPassword(env, "wrong-password"), false);
  assert.equal(await verifyAdminPassword({}, env.PAYMENT_ADMIN_SECRET), false);
});

test("admin session cookie is signed, scoped and expires", async () => {
  const now = 1_800_000_000;
  const cookie = await createAdminCookie(env, now);
  assert.match(cookie, /^stitchlab_payment_admin=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/api\/admin/);

  const value = cookie.split(";")[0];
  const request = new Request("https://stitchlabai.space/api/admin/orders", {
    headers: { Cookie: value }
  });
  assert.equal(await isAdminAuthenticated(request, env, now + 60), true);
  assert.equal(await isAdminAuthenticated(request, env, now + 8 * 60 * 60 + 1), false);

  const [cookieName, token] = value.split("=");
  const [payload, signature] = token.split(".");
  const changedSignature = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  const tamperedRequest = new Request("https://stitchlabai.space/api/admin/orders", {
    headers: { Cookie: cookieName + "=" + payload + "." + changedSignature }
  });
  assert.equal(await isAdminAuthenticated(tamperedRequest, env, now + 60), false);
});

test("stored access codes are encrypted and can be decrypted only with the configured signing secret", async () => {
  const code = "SLP-0123456789ABCDEF0123456789ABCDEF";
  const encrypted = await encryptProCode(env.PRO_TOKEN_SECRET, code);
  assert.match(encrypted, /^v1\./);
  assert.doesNotMatch(encrypted, /0123456789ABCDEF/);
  assert.equal(await decryptProCode(env.PRO_TOKEN_SECRET, encrypted), code);
  await assert.rejects(() => decryptProCode("different-secret-".repeat(4), encrypted));
});


test("Zoho Mail delivery detects its region from MX, refreshes OAuth and sends escaped HTML", async () => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed, options });
    if (parsed.hostname === "cloudflare-dns.com") {
      return new Response(JSON.stringify({
        Status: 0,
        Answer: [
          { type: 15, data: "10 mx.zoho.in." },
          { type: 15, data: "20 mx2.zoho.in." },
          { type: 15, data: "50 mx3.zoho.in." }
        ]
      }), { status: 200, headers: { "Content-Type": "application/dns-json" } });
    }
    if (parsed.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "zoho_access_token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/api/accounts") {
      return new Response(JSON.stringify({
        status: { code: 200, description: "success" },
        data: [{
          accountId: "2560636000000008002",
          primaryEmailAddress: "arslan@stitchlabai.space",
          enabled: true
        }]
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/api/accounts/2560636000000008002/messages") {
      return new Response(JSON.stringify({
        status: { code: 200, description: "success" },
        data: { messageId: "zoho_message_123" }
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    throw new Error("Unexpected Zoho API request: " + parsed.href);
  };

  try {
    const id = await sendProAccessEmail({
      ZOHO_CLIENT_ID: "zoho-client-id",
      ZOHO_CLIENT_SECRET: "zoho-client-secret",
      ZOHO_REFRESH_TOKEN: "zoho-refresh-token",
      PAYMENT_FROM_EMAIL: "arslan@stitchlabai.space"
    }, {
      id: "order-1",
      customer_name: '<img src=x onerror="alert(1)">',
      customer_email: "buyer@example.com"
    }, "SLP-0123456789ABCDEF0123456789ABCDEF", "test-delivery-1");

    assert.equal(id, "zoho_message_123");
    assert.equal(calls.length, 4);
    assert.equal(calls[0].url.hostname, "cloudflare-dns.com");
    assert.equal(calls[0].url.searchParams.get("name"), "stitchlabai.space");
    assert.equal(calls[1].url.origin, "https://accounts.zoho.in");
    assert.equal(calls[1].url.pathname, "/oauth/v2/token");
    assert.equal(calls[1].url.searchParams.has("grant_type"), false);
    assert.equal(calls[1].url.searchParams.has("client_id"), false);
    assert.equal(calls[1].url.searchParams.has("client_secret"), false);
    assert.equal(calls[1].url.searchParams.has("refresh_token"), false);
    assert.equal(calls[1].options.method, "POST");
    assert.equal(calls[1].options.headers["Content-Type"], "application/x-www-form-urlencoded");
    const tokenParams = new URLSearchParams(calls[1].options.body);
    assert.equal(tokenParams.get("grant_type"), "refresh_token");
    assert.equal(tokenParams.get("client_id"), "zoho-client-id");
    assert.equal(tokenParams.get("client_secret"), "zoho-client-secret");
    assert.equal(tokenParams.get("refresh_token"), "zoho-refresh-token");
    assert.equal(calls[2].url.toString(), "https://mail.zoho.in/api/accounts");
    assert.equal(calls[2].options.headers.Authorization, "Zoho-oauthtoken zoho_access_token");
    assert.equal(calls[3].url.toString(), "https://mail.zoho.in/api/accounts/2560636000000008002/messages");
    assert.equal(calls[3].options.headers.Authorization, "Zoho-oauthtoken zoho_access_token");
    const message = JSON.parse(calls[3].options.body);
    assert.equal(message.fromAddress, "arslan@stitchlabai.space");
    assert.equal(message.toAddress, "buyer@example.com");
    assert.equal(message.mailFormat, "html");
    assert.match(message.content, /&lt;img/);
    assert.doesNotMatch(message.content, /<img src=x/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Zoho OAuth failures expose the provider error code without exposing credentials", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: "invalid_client_secret"
  }), { status: 400, headers: { "Content-Type": "application/json" } });
  try {
    await assert.rejects(
      () => sendProAccessEmail({
        ZOHO_ACCOUNTS_BASE_URL: "https://accounts.zoho.com",
        ZOHO_MAIL_API_BASE_URL: "https://mail.zoho.com",
        PAYMENT_FROM_EMAIL: "arslan@stitchlabai.space",
        ZOHO_CLIENT_ID: "client-id-not-for-production",
        ZOHO_CLIENT_SECRET: "secret-not-for-production",
        ZOHO_REFRESH_TOKEN: "refresh-not-for-production"
      }, { customer_name: "Buyer", customer_email: "buyer@example.com" }, "SLP-test", "attempt"),
      /Zoho OAuth returned HTTP 400: invalid_client_secret/
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Zoho HTML OAuth failures expose only a sanitized diagnostic", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    "<html><head><title>Access denied</title></head><body>Request blocked. refresh_token=1000.secretvalue</body></html>",
    { status: 400, headers: { "Content-Type": "text/html;charset=UTF-8", "Server": "edge-test" } }
  );
  try {
    await assert.rejects(
      () => sendProAccessEmail({
        ZOHO_ACCOUNTS_BASE_URL: "https://accounts.zoho.com",
        ZOHO_MAIL_API_BASE_URL: "https://mail.zoho.com",
        PAYMENT_FROM_EMAIL: "arslan@stitchlabai.space",
        ZOHO_CLIENT_ID: "client",
        ZOHO_CLIENT_SECRET: "secret",
        ZOHO_REFRESH_TOKEN: "refresh"
      }, { customer_name: "Buyer", customer_email: "buyer@example.com" }, "SLP-test", "attempt"),
      error => {
        assert.match(error.message, /Access denied/);
        assert.match(error.message, /Request blocked/);
        assert.match(error.message, /server: edge-test/);
        assert.doesNotMatch(error.message, /1000\\.secretvalue/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Zoho delivery fails closed if sender mailbox is missing", async () => {
  const previousFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("unexpected network request");
  };
  try {
    await assert.rejects(
      () => sendProAccessEmail({}, { customer_name: "Buyer", customer_email: "buyer@example.com" }, "SLP-test", "attempt"),
      /PAYMENT_FROM_EMAIL/
    );
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Zoho region auto-detection rejects unknown or mixed MX configurations", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    Status: 0,
    Answer: [
      { type: 15, data: "10 mx.zoho.com." },
      { type: 15, data: "20 mx2.zoho.in." }
    ]
  }), { status: 200, headers: { "Content-Type": "application/dns-json" } });
  try {
    await assert.rejects(
      () => sendProAccessEmail({
        PAYMENT_FROM_EMAIL: "arslan@stitchlabai.space",
        ZOHO_CLIENT_ID: "client",
        ZOHO_CLIENT_SECRET: "secret",
        ZOHO_REFRESH_TOKEN: "refresh"
      }, { customer_name: "Buyer", customer_email: "buyer@example.com" }, "SLP-test", "attempt"),
      /conflicting Zoho MX regions/
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("payment submissions accept only server-defined plans and payment methods", async () => {
  const { onRequestPost } = await import("../functions/api/payments/submit.js");
  let batchCalls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() { return { attempts: 1 }; }
          };
        }
      };
    },
    async batch(statements) {
      batchCalls.push(statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const env = {
    PRO_ACCESS_DB: db,
    PRO_TOKEN_SECRET: "pro-token-secret-".repeat(4)
  };
  const base = {
    name: "Test Buyer",
    email: "Buyer@Example.com",
    whatsapp: "+923001234567",
    transaction_ref: "TXN-123456",
    plan: "Pro Studio Pass ($20 / PKR 5,600 mo)",
    payment_region: "Pakistan (JazzCash / U-Paisa 03358074323)"
  };
  const makeRequest = body => new Request("https://stitchlabai.space/api/payments/submit", {
    method: "POST",
    headers: {
      Origin: "https://stitchlabai.space",
      "Content-Type": "application/json",
      "CF-Connecting-IP": "203.0.113.22"
    },
    body: JSON.stringify(body)
  });

  const validResponse = await onRequestPost({ request: makeRequest(base), env });
  const valid = await validResponse.json();
  assert.equal(validResponse.status, 201);
  assert.equal(valid.ok, true);
  const orderInsert = batchCalls[0][0];
  assert.match(orderInsert.sql, /INSERT INTO payment_orders/);
  assert.equal(orderInsert.values[4], "pro_studio_pass");
  assert.equal(orderInsert.values[5], "Pro Studio Pass ($20 / PKR 5,600 mo)");
  assert.equal(orderInsert.values[6], "jazzcash_upaisa");
  assert.equal(orderInsert.values[2], "buyer@example.com");

  const alteredPlan = await onRequestPost({
    request: makeRequest({ ...base, plan: "Pro Studio Pass ($1 / PKR 1)" }),
    env
  });
  assert.equal(alteredPlan.status, 400);
  assert.equal((await alteredPlan.json()).error, "invalid_plan");

  const alteredMethod = await onRequestPost({
    request: makeRequest({ ...base, payment_region: "Some other payment service" }),
    env
  });
  assert.equal(alteredMethod.status, 400);
  assert.equal((await alteredMethod.json()).error, "invalid_payment_method");
  assert.equal(batchCalls.length, 1);
});
