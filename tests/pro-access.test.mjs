import test from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
globalThis.crypto = webcrypto;
const source = await readFile(new URL("../functions/_shared/pro-access.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source, "utf8").toString("base64");
const access = await import(moduleUrl);
const SECRET = "test-secret-that-is-long-enough-for-hmac-signing-0123456789";
const CODE = "SLP-0123456789ABCDEF0123456789ABCDEF";
const digest = createHash("sha256").update(access.normalizeAccessCode(CODE), "utf8").digest("hex");

test("normalizes access codes consistently", () => {
  assert.equal(access.normalizeAccessCode(" slp-0123-4567-89ab-cdef-0123-4567-89ab-cdef "), "SLP0123456789ABCDEF0123456789ABCDEF");
});
test("validates only matching SHA-256 access-code hashes", async () => {
  const env = { PRO_ACCESS_CODES_SHA256: JSON.stringify([digest]) };
  assert.equal(await access.accessCodeIsValid(env, CODE), true);
  assert.equal(await access.accessCodeIsValid(env, "SLP-FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"), false);
  assert.equal(await access.accessCodeIsValid(env, "short"), false);
});
test("fails closed for missing or malformed server-side code configuration", async () => {
  await assert.rejects(() => access.accessCodeIsValid({}, CODE), /missing/);
  await assert.rejects(() => access.accessCodeIsValid({ PRO_ACCESS_CODES_SHA256: "not-json" }, CODE), /JSON array/);
  await assert.rejects(() => access.accessCodeIsValid({ PRO_ACCESS_CODES_SHA256: JSON.stringify(["not-a-sha256"]) }, CODE), /invalid/);
});
test("issues a signed session and verifies its claims", async () => {
  const env = { PRO_TOKEN_SECRET: SECRET }, issuedAt = 1_800_000_000;
  const claims = await access.verifySession(env, await access.signSession(env, issuedAt), issuedAt + 1);
  assert.equal(claims.iss, "stitchlabai-workplan");
  assert.equal(claims.sub, "pro");
  assert.equal(claims.iat, issuedAt);
  assert.equal(claims.exp, issuedAt + 30 * 24 * 60 * 60);
  assert.ok(claims.jti);
});
test("rejects expired, tampered, malformed and differently signed sessions", async () => {
  const env = { PRO_TOKEN_SECRET: SECRET }, now = 1_800_000_000;
  const token = await access.signSession(env, now), parts = token.split(".");
  assert.equal(await access.verifySession(env, token, now + 30 * 24 * 60 * 60), null);
  assert.equal(await access.verifySession({ PRO_TOKEN_SECRET: SECRET + "-different" }, token, now + 1), null);
  assert.equal(await access.verifySession(env, parts[0] + "." + parts[1] + ".invalid", now + 1), null);
  assert.equal(await access.verifySession(env, "not-a-token", now + 1), null);
});
test("rejects weak or missing HMAC secrets", async () => {
  await assert.rejects(() => access.signSession({ PRO_TOKEN_SECRET: "short" }), /missing/);
  assert.equal(await access.verifySession({ PRO_TOKEN_SECRET: "short" }, "not-a-token"), null);
});
test("requires same-origin requests", () => {
  const valid = new Request("https://studio.example/api/pro/verify", { method: "POST", headers: { Origin: "https://studio.example" } });
  const foreign = new Request("https://studio.example/api/pro/verify", { method: "POST", headers: { Origin: "https://attacker.example" } });
  const missing = new Request("https://studio.example/api/pro/verify", { method: "POST" });
  assert.equal(access.isSameOrigin(valid), true);
  assert.equal(access.isSameOrigin(foreign), false);
  assert.equal(access.isSameOrigin(missing), false);
});
test("limits repeated attempts per hashed client key", async () => {
  const values = new Map();
  const env = { PRO_TOKEN_SECRET: SECRET, PRO_ACCESS_LIMITS: {
    async get(key) { return values.get(key) || null; },
    async put(key, value, options) { values.set(key, value); assert.equal(options.expirationTtl, 15 * 60); }
  }};
  const request = new Request("https://studio.example/api/pro/verify", { headers: { "CF-Connecting-IP": "203.0.113.10" } });
  for (let i = 0; i < 8; i++) assert.equal(await access.rateLimitExceeded(request, env), false);
  assert.equal(await access.rateLimitExceeded(request, env), true);
  const other = new Request("https://studio.example/api/pro/verify", { headers: { "CF-Connecting-IP": "203.0.113.11" } });
  assert.equal(await access.rateLimitExceeded(other, env), false);
});
test("returns no-store security headers for API JSON", async () => {
  const response = access.jsonResponse({ ok: false }, 401);
  assert.equal(response.status, 401);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual(await response.json(), { ok: false });
});
