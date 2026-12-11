import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/service/activate.js";
import { onRequestPost as onServiceSession } from "../functions/api/service/session.js";

function fakeDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              calls.push({ sql, params });
              if (sql.startsWith("UPDATE payment_orders")) return { id: "order-123" };
              return null;
            }
          };
        }
      };
    }
  };
}

test("Architect + Audit activation consumes a one-time magic link and sets an HttpOnly service cookie", async () => {
  const db = fakeDb();
  const request = new Request("https://stitchlabai.space/api/service/activate", {
    method: "POST",
    headers: {
      Origin: "https://stitchlabai.space",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ token: "a".repeat(43) })
  });
  const response = await onRequestPost({ request, env: { PRO_ACCESS_DB: db } });
  const body = await response.json();
  const cookie = response.headers.get("Set-Cookie") || "";
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.match(cookie, /^stitchlab_audit_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Path=\/api\/service/);
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /service_access_token_used_at IS NULL/);
  assert.match(db.calls[0].sql, /plan_key = 'architect_audit'/);
  assert.equal(db.calls[0].params[2] - db.calls[0].params[0], 10 * 365 * 86400);
});

test("Architect + Audit activation rejects foreign origins and malformed links", async () => {
  const db = fakeDb();
  const foreign = new Request("https://stitchlabai.space/api/service/activate", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ token: "a".repeat(43) })
  });
  assert.equal((await onRequestPost({ request: foreign, env: { PRO_ACCESS_DB: db } })).status, 403);

  const malformed = new Request("https://stitchlabai.space/api/service/activate", {
    method: "POST",
    headers: { Origin: "https://stitchlabai.space", "Content-Type": "application/json" },
    body: JSON.stringify({ token: "short" })
  });
  assert.equal((await onRequestPost({ request: malformed, env: { PRO_ACCESS_DB: db } })).status, 401);
  assert.equal(db.calls.length, 0);
});

test("Architect + Audit project session exposes the four-milestone delivery entitlement", async () => {
  const order = {
    id: "order-12345678",
    customer_name: "Test Customer",
    customer_email: "customer@example.com",
    plan_label: "Architect + Vibe-Code Audit ($249 / PKR 69,000)",
    reviewed_at: 1_800_000_000,
    service_session_expires_at: 2_200_000_000
  };
  const db = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              assert.match(sql, /status = 'approved'/);
              assert.match(sql, /plan_key = 'architect_audit'/);
              assert.ok(params[0]);
              return order;
            }
          };
        }
      };
    }
  };
  const request = new Request("https://stitchlabai.space/api/service/session", {
    method: "POST",
    headers: {
      Origin: "https://stitchlabai.space",
      Cookie: "stitchlab_audit_session=valid-session-token"
    }
  });
  const response = await onServiceSession({ request, env: { PRO_ACCESS_DB: db } });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service.plan, "architect_audit");
  assert.equal(body.service.status, "active");
  assert.equal(body.service.milestoneLimit, 4);
  assert.equal(body.service.includedDeliverables.length, 5);
  assert.match(body.service.includedDeliverables[0], /Four milestone specifications/);
});

test("Architect + Audit service session rejects a missing service cookie", async () => {
  const request = new Request("https://stitchlabai.space/api/service/session", {
    method: "POST",
    headers: { Origin: "https://stitchlabai.space" }
  });
  const response = await onServiceSession({
    request,
    env: { PRO_ACCESS_DB: { prepare() { throw new Error("Database must not be queried"); } } }
  });
  assert.equal(response.status, 401);
});
