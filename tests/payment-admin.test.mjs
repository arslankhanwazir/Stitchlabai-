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


test("Resend delivery uses the configured sender and recipient with escaped HTML", async () => {
  const previousFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ id: "email_test_123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  try {
    const id = await sendProAccessEmail({
      RESEND_API_KEY: "re_test_api_key",
      PAYMENT_FROM_EMAIL: "StitchLab AI <access@stitchlabai.space>"
    }, {
      id: "order-1",
      customer_name: '<img src=x onerror="alert(1)">',
      customer_email: "buyer@example.com"
    }, "SLP-0123456789ABCDEF0123456789ABCDEF", "test-idempotency-1");
    assert.equal(id, "email_test_123");
    assert.equal(captured.url, "https://api.resend.com/emails");
    assert.equal(captured.options.headers.Authorization, "Bearer re_test_api_key");
    assert.equal(captured.options.headers["Idempotency-Key"], "test-idempotency-1");
    assert.deepEqual(captured.body.to, ["buyer@example.com"]);
    assert.match(captured.body.html, /&lt;img/);
    assert.doesNotMatch(captured.body.html, /<img src=x/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
