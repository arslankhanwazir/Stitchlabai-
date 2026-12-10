import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../functions/_shared/pro-access.js", import.meta.url), "utf8");
const workplanHtml = await readFile(new URL("../workplan-studio.html", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source, "utf8").toString("base64");
const access = await import(moduleUrl);
const SECRET = "test-secret-that-is-long-enough-for-hmac-signing-0123456789";
const CODE = "SLP-0123456789ABCDEF0123456789ABCDEF";
const HASH = await access.hashAccessCode(CODE);

function createD1(seed = []) {
  const codes = new Map(seed.map(row => [row.code_hash, { plan: "pro_studio_pass", ...row }]));
  const attempts = new Map();
  const db = {
    codes,
    attempts,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.startsWith("UPDATE pro_access_codes")) {
                assert.match(sql, /plan = 'pro_studio_pass'/);
                assert.match(sql, /JOIN payment_orders previous_order/);
                const [redeemedAt, baseExpiry, _renewalNow, compareNow, hash, now] = params;
                const row = codes.get(hash);
                if (!row || row.plan !== "pro_studio_pass" || row.redeemed_at !== null || row.activation_expires_at <= now || row.revoked_at !== null || row.order_status === "pending") return null;
                const previousExpiry = Math.max(0, ...Array.from(codes.values())
                  .filter(item => item.id !== row.id && item.plan === "pro_studio_pass" &&
                    item.customer_email && row.customer_email &&
                    item.customer_email.toLowerCase() === row.customer_email.toLowerCase() &&
                    item.revoked_at === null && item.entitlement_expires_at > compareNow)
                  .map(item => Number(item.entitlement_expires_at)));
                row.redeemed_at = redeemedAt;
                row.entitlement_expires_at = baseExpiry + (previousExpiry > compareNow ? previousExpiry - compareNow : 0);
                return { id: row.id, redeemed_at: row.redeemed_at, entitlement_expires_at: row.entitlement_expires_at };
              }
              if (sql.startsWith("SELECT id, plan, redeemed_at, entitlement_expires_at, revoked_at FROM pro_access_codes")) {
                assert.match(sql, /plan = 'pro_studio_pass'/);
                const [id] = params;
                const row = Array.from(codes.values()).find(item => item.id === id);
                if (!row || row.plan !== "pro_studio_pass") return null;
                return {
                  id: row.id, plan: row.plan, redeemed_at: row.redeemed_at,
                  entitlement_expires_at: row.entitlement_expires_at, revoked_at: row.revoked_at
                };
              }
              if (sql.startsWith("INSERT INTO pro_access_attempts")) {
                const [clientHash, now, cutoff, resetTime, cutoffForAttempts] = params;
                let row = attempts.get(clientHash);
                if (!row) row = { window_started_at: now, attempts: 1 };
                else if (row.window_started_at <= cutoff) row = { window_started_at: resetTime, attempts: 1 };
                else row.attempts += 1;
                attempts.set(clientHash, row);
                return { attempts: row.attempts };
              }
              throw new Error("Unexpected D1 query: " + sql);
            }
          };
        }
      };
    }
  };
  return db;
}

test("normalizes and hashes formatted activation codes", async () => {
  assert.equal(access.normalizeAccessCode(" slp-0123-4567-89ab-cdef-0123-4567-89ab-cdef "), "SLP0123456789ABCDEF0123456789ABCDEF");
  assert.equal(HASH, createHash("sha256").update("SLP0123456789ABCDEF0123456789ABCDEF").digest("hex"));
  assert.equal(await access.hashAccessCode("short"), null);
});

test("redeems a Pro code exactly once and creates a 30-day entitlement", async () => {
  const now = 1_800_000_000;
  const db = createD1([{ id: "code-1", code_hash: HASH, activation_expires_at: now + 90 * 86400, redeemed_at: null, entitlement_expires_at: null, revoked_at: null }]);
  const env = { PRO_ACCESS_DB: db };
  const first = await access.redeemProCode(env, HASH, now);
  const second = await access.redeemProCode(env, HASH, now + 1);
  assert.equal(first.id, "code-1");
  assert.equal(first.entitlement_expires_at, now + 30 * 86400);
  assert.equal(second, null);
});



test("renewal adds 30 days after remaining paid time instead of resetting the clock", async () => {
  const now = 1_800_000_000;
  const db = createD1([
    {
      id: "old-code",
      code_hash: "a".repeat(64),
      customer_email: "client@example.com",
      activation_expires_at: now + 90 * 86400,
      redeemed_at: now - 20 * 86400,
      entitlement_expires_at: now + 10 * 86400,
      revoked_at: null
    },
    {
      id: "renewal-code",
      code_hash: "b".repeat(64),
      customer_email: "CLIENT@example.com",
      activation_expires_at: now + 90 * 86400,
      redeemed_at: null,
      entitlement_expires_at: null,
      revoked_at: null,
      order_status: "approved"
    }
  ]);
  const result = await access.redeemProCode({ PRO_ACCESS_DB: db }, "b".repeat(64), now);
  assert.equal(result.id, "renewal-code");
  assert.equal(result.entitlement_expires_at, now + 40 * 86400);
});

test("does not redeem expired, revoked or already redeemed codes", async () => {
  const now = 1_800_000_000;
  const db = createD1([
    { id: "expired", code_hash: "a".repeat(64), activation_expires_at: now - 1, redeemed_at: null, entitlement_expires_at: null, revoked_at: null },
    { id: "revoked", code_hash: "b".repeat(64), activation_expires_at: now + 100, redeemed_at: null, entitlement_expires_at: null, revoked_at: now - 10 },
    { id: "used", code_hash: "c".repeat(64), activation_expires_at: now + 100, redeemed_at: now - 10, entitlement_expires_at: now + 1000, revoked_at: null }
  ]);
  for (const hash of ["a".repeat(64), "b".repeat(64), "c".repeat(64)]) {
    assert.equal(await access.redeemProCode({ PRO_ACCESS_DB: db }, hash, now), null);
  }
});

test("issues a signed session tied to one database entitlement", async () => {
  const now = 1_800_000_000, expires = now + 30 * 86400, env = { PRO_TOKEN_SECRET: SECRET };
  const token = await access.signSession(env, "code-1", expires, now);
  const claims = await access.verifySession(env, token, now + 1);
  assert.equal(claims.cid, "code-1");
  assert.equal(claims.exp, expires);
  assert.equal(claims.sub, "pro");
});


test("refuses a non-Pro plan code at redemption and session validation", async () => {
  const now = 1_800_000_000;
  const wrongPlanHash = "f".repeat(64);
  const db = createD1([{
    id: "audit-code",
    code_hash: wrongPlanHash,
    plan: "architect_audit",
    activation_expires_at: now + 90 * 86400,
    redeemed_at: null,
    entitlement_expires_at: now + 30 * 86400,
    revoked_at: null
  }]);
  const env = { PRO_ACCESS_DB: db };
  assert.equal(await access.redeemProCode(env, wrongPlanHash, now), null);
  assert.equal(await access.findActiveEntitlement(env, "audit-code", now), null);
});
test("supports a valid signed session when prepaid renewal balances are stacked", async () => {
  const now = 1_800_000_000;
  const expires = now + 4 * 365 * 86400;
  const token = await access.signSession({ PRO_TOKEN_SECRET: SECRET }, "long-term-code", expires, now);
  const claims = await access.verifySession({ PRO_TOKEN_SECRET: SECRET }, token, now + 1);
  assert.equal(claims.cid, "long-term-code");
  assert.equal(claims.exp, expires);
});

test("rejects expired, tampered, malformed and differently signed sessions", async () => {
  const now = 1_800_000_000, env = { PRO_TOKEN_SECRET: SECRET }, token = await access.signSession(env, "code-1", now + 30 * 86400, now);
  const parts = token.split(".");
  assert.equal(await access.verifySession(env, token, now + 30 * 86400), null);
  assert.equal(await access.verifySession({ PRO_TOKEN_SECRET: SECRET + "-different" }, token, now + 1), null);
  assert.equal(await access.verifySession(env, parts[0] + "." + parts[1] + ".invalid", now + 1), null);
  assert.equal(await access.verifySession(env, "malformed", now + 1), null);
});

test("database entitlement check supports immediate revocation and expiry", async () => {
  const now = 1_800_000_000;
  const db = createD1([{ id: "code-1", code_hash: HASH, activation_expires_at: now + 1000, redeemed_at: now - 1, entitlement_expires_at: now + 500, revoked_at: null }]);
  const env = { PRO_ACCESS_DB: db };
  assert.equal((await access.findActiveEntitlement(env, "code-1", now)).id, "code-1");
  db.codes.get(HASH).revoked_at = now + 1;
  assert.equal(await access.findActiveEntitlement(env, "code-1", now), null);
});

test("rate limits attempts by hashed client identity with a rolling 15-minute window", async () => {
  const db = createD1(), env = { PRO_ACCESS_DB: db, PRO_TOKEN_SECRET: SECRET };
  const request = new Request("https://studio.example/api/pro/verify", { headers: { "CF-Connecting-IP": "203.0.113.10" } });
  const now = 1_800_000_000;
  for (let i = 0; i < 8; i++) assert.equal(await access.rateLimitExceeded(request, env, "pro-verify", now + i), false);
  assert.equal(await access.rateLimitExceeded(request, env, "pro-verify", now + 9), true);
  assert.equal(await access.rateLimitExceeded(request, env, "pro-verify", now + 901), false);
  // Rate limits for separate API purposes must not lock each other out.
  for (let i = 0; i < 8; i++) assert.equal(await access.rateLimitExceeded(request, env, "payment-submit", now + 902 + i), false);
  assert.equal(await access.rateLimitExceeded(request, env, "payment-submit", now + 911), true);
  assert.equal(await access.rateLimitExceeded(request, env, "payment-admin-login", now + 912), false);
});

test("requires same-origin requests and returns no-store API headers", async () => {
  const valid = new Request("https://studio.example/api/pro/verify", { method: "POST", headers: { Origin: "https://studio.example" } });
  const foreign = new Request("https://studio.example/api/pro/verify", { method: "POST", headers: { Origin: "https://attacker.example" } });
  assert.equal(access.isSameOrigin(valid), true);
  assert.equal(access.isSameOrigin(foreign), false);
  const response = access.jsonResponse({ ok: false }, 401);
  assert.equal(response.status, 401);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
});


test("Architect + Audit checkout cannot present the Pro access-code entry tab", () => {
  assert.match(workplanHtml, /const isAuditTier = tierKey === 'audit'/);
  assert.match(workplanHtml, /unlockTab\.hidden = isAuditTier/);
  assert.match(workplanHtml, /unlockTab\.style\.display = isAuditTier \? 'none' : ''/);
  assert.match(workplanHtml, /if \(isAuditTier && tabKey === 'unlock'\) tabKey = 'pk'/);
});


test("customer plan cards show Pro expiry and separate Architect Audit service status", () => {
  assert.match(workplanHtml, /id="pro-plan-card"/);
  assert.match(workplanHtml, /id="pro-plan-activated"/);
  assert.match(workplanHtml, /id="pro-plan-expires"/);
  assert.match(workplanHtml, /id="audit-plan-card"/);
  assert.match(workplanHtml, /id="audit-project-status"/);
  assert.match(workplanHtml, /restorePlanSessions/);
  assert.match(workplanHtml, /window\.setInterval\(restorePlanSessions, 60 \* 1000\)/);
  assert.match(workplanHtml, /Architect \+ Audit \(\$249 \/ PKR 69,000\)/);
  assert.match(workplanHtml, /Request \$249 USD Payoneer link/);
});


test("pricing cards identify the active plan and keep the other plan available", () => {
  assert.match(workplanHtml, /data-plan-card="pro"/);
  assert.match(workplanHtml, /data-plan-card="audit"/);
  assert.match(workplanHtml, /id="pro-pricing-state"/);
  assert.match(workplanHtml, /id="audit-pricing-state"/);
  assert.match(workplanHtml, /function renderPricingPlanStates\(\)/);
  assert.match(workplanHtml, /button\.disabled = plan\.active/);
  assert.match(workplanHtml, /button\.textContent = plan\.active/);
  assert.match(workplanHtml, /renderPricingPlanStates\(\);/);
  assert.match(workplanHtml, /Renew Pro Access \(\$20\)/);
  assert.match(workplanHtml, /YOUR PROJECT IS ACTIVE/);
});
