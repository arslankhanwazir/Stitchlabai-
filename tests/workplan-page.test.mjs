import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(resolve(ROOT, "workplan-studio.html"), "utf8");

test("SEO title, description, canonical and H1 are present", () => {
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "";
  const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1] || "";
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i)?.[1] || "";
  assert.match(title, /PDF Workplan/i);
  assert.match(title, /Claude Code/i);
  assert.ok(description.length >= 110 && description.length <= 160);
  assert.equal(canonical, "https://stitchlabai.space/workplan-studio");
  assert.equal((html.match(/<h1\b/gi) || []).length, 1);
});

test("HTML IDs are unique and element references resolve", () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const set = new Set(ids);
  assert.equal(set.size, ids.length, "duplicate IDs");
  const references = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map(match => match[1]);
  assert.deepEqual([...new Set(references.filter(id => !set.has(id)))], []);
  const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map(match => match[1]).filter(Boolean);
  assert.deepEqual([...new Set(anchors.filter(id => !set.has(id)))], []);
});

test("inline JavaScript and JSON-LD parse", () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  let js = 0, jsonLd = 0;
  for (const item of scripts) {
    const attributes = item[1], body = item[2].trim();
    if (!body) continue;
    if (/application\/ld\+json/i.test(attributes)) {
      JSON.parse(body); jsonLd += 1;
    } else {
      new vm.Script(body); js += 1;
    }
  }
  assert.ok(jsonLd >= 1);
  assert.ok(js >= 2);
});

test("new OCR, semantic and review controls are wired in the page", async () => {
  for (const id of [
    "pdf-input", "ocr-panel", "btn-run-ocr", "btn-run-semantic-review",
    "semantic-status", "workplan-text", "btn-run-review",
    "btn-export-traceability", "btn-copy-review", "btn-verify-code", "payment-form", "cust-email", "cust-whatsapp"
  ]) assert.ok(html.includes('id="' + id + '"'), "missing " + id);
  assert.ok(html.indexOf('<script src="/assets/workplan-engine.js"></script>') >= 0);
  await readFile(resolve(ROOT, "assets/workplan-engine.js"), "utf8");
  await readFile(resolve(ROOT, "assets/site-consent.js"), "utf8");
});

test("Architect + Audit, Pro and Free retain separate milestone entitlements", async () => {
  const entitlementSource = await readFile(resolve(ROOT, "assets/workplan-entitlements.js"), "utf8");
  assert.ok(html.includes('<script src="/assets/workplan-entitlements.js"></script>'));
  assert.match(html, /Architect \+ Audit Project Active — Four Milestones Unlocked/);
  assert.match(html, /Unlimited milestones, PDF workplans/);
  assert.match(html, /Four milestone specifications unlocked for one project/);
  const input = html.match(/<input id="pdf-input"[^>]+>/)?.[0] || "";
  assert.match(input, /accept="[^"]*\.zip/);
  assert.match(html, /async function importWorkplanZip\(file\)/);
  assert.match(html, /ensureWorkplanExportAccess/);
  assert.match(entitlementSource, /milestoneLimit: 4/);
  assert.match(entitlementSource, /milestoneLimit: Number\.POSITIVE_INFINITY/);
});

test("client no longer contains reusable Pro codes or a localStorage entitlement", () => {
  assert.doesNotMatch(html, /PRO_ACCESS_CODES/);
  assert.doesNotMatch(html, /stitchlab_workplan_pro/);
  assert.match(html, /\/api\/pro\/verify/);
  assert.match(html, /\/api\/pro\/session/);
});

test("commercial prices and payment destinations are preserved", () => {
  for (const marker of [
    "Free Builder", "$0", "Pro Studio Pass", "$20", "Architect + Audit", "$249",
    "03358074323",
    "https://link.payoneer.com/Token?t=0CAC6D5A16304AD38B7E37B9BC607265&src=pl",
    "Request $249 USD Payoneer link", "wa.me/923358074323?text=Please%20send%20me%20the%20Payoneer%20payment%20link%20for%20the%20%24249%20Architect%20%2B%20Audit%20plan."
  ]) assert.ok(html.includes(marker), "missing " + marker);
  assert.doesNotMatch(html, /787999581A694DA497E4BFC80A5B1D13/);
});

test("PDF, OCR and semantic privacy claims are disclosed", () => {
  assert.match(html, /PDF text extraction.*browser/i);
  assert.match(html, /OCR.*browser/i);
  assert.match(html, /workplan text.*not sent/i);
  assert.match(html, /Xenova\/all-MiniLM-L6-v2/);
  assert.match(html, /tesseract\.js@7\.0\.0/);
});


test("payment submission is stored first and sends the owner a server-side Zoho notification", async () => {
  assert.match(html, /name="email"[^>]*type="email"[^>]*required/);
  assert.match(html, /name="whatsapp"/);
  assert.match(html, /fetch\('\/api\/payments\/submit'/);
  assert.match(html, /code is emailed after payment approval/i);
  assert.doesNotMatch(html, /You will receive your Access Code shortly/);
  assert.doesNotMatch(html, /api\.web3forms\.com\/submit/);
  assert.doesNotMatch(html, /name="access_key"/);

  const submitApi = await readFile(resolve(ROOT, "functions/api/payments/submit.js"), "utf8");
  const paymentEmail = await readFile(resolve(ROOT, "functions/_shared/payment-email.js"), "utf8");
  assert.match(submitApi, /sendPaymentOrderNotificationEmail\(env,/);
  assert.ok(
    submitApi.indexOf("await env.PRO_ACCESS_DB.batch") < submitApi.indexOf("await sendPaymentOrderNotificationEmail"),
    "the order must be committed before the notification is sent"
  );
  assert.match(submitApi, /catch\s*\(notificationError\)/);
  assert.match(paymentEmail, /PAYMENT_ADMIN_NOTIFICATION_EMAIL = "arslankhanwazir@gmail\.com"/);
  for (const field of ["Order reference", "Customer name", "Customer email", "WhatsApp", "Requested plan", "Payment method", "Transaction reference"]) {
    assert.ok(paymentEmail.includes(field), "missing notification field: " + field);
  }
  assert.match(paymentEmail, /https:\/\/stitchlabai\.space\/payments-admin/);

  const dashboard = await readFile(resolve(ROOT, "payments-admin.html"), "utf8");
  assert.match(dashboard, /name="robots" content="noindex,nofollow"/);
  assert.match(dashboard, /Approve &amp; email Pro code/);
  assert.match(dashboard, /\/api\/admin\/orders/);
});


test("private payment dashboard has valid inline JavaScript and unique IDs", async () => {
  const dashboard = await readFile(resolve(ROOT, "payments-admin.html"), "utf8");
  const ids = [...dashboard.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate dashboard IDs");
  const scripts = [...dashboard.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const inline = scripts.filter(match => !/\bsrc\s*=/.test(match[1]) && match[2].trim());
  assert.equal(inline.length, 1);
  for (const script of inline) new vm.Script(script[2]);
  assert.match(dashboard, /Private workspace/);
  assert.match(dashboard, /id="test-owner-email"/);
  assert.match(dashboard, /mode:\s*"owner_notification_test"/);
  assert.match(dashboard, /SEND_ONE_OWNER_NOTIFICATION_TEST/);
  assert.match(dashboard, /arslankhanwazir@gmail\.com/);
});

test("imported milestone specs do not append the project name twice", () => {
  assert.match(html, /titleWithProject/);
  assert.match(html, /milestoneHeading\.toLowerCase\(\)\.endsWith\(proj\.toLowerCase\(\)\)/);
});
