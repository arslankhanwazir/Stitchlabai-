const test = require("node:test");
const assert = require("node:assert/strict");
const entitlements = require("../assets/workplan-entitlements.js");
const rows = [1, 2, 3, 4, 5].map(index => ({ index }));

test("Free Builder exposes only Milestone 1 and no paid export", () => {
  const access = entitlements.resolve(null, null);
  assert.equal(access.tier, "free");
  assert.equal(access.milestoneLimit, 1);
  assert.equal(access.canExport, false);
  assert.deepEqual(entitlements.selectMilestones(rows, access).map(row => row.index), [1]);
});
test("Pro Studio Pass retains unlimited milestone and export access", () => {
  const access = entitlements.resolve({ ok: true, status: "active" }, null);
  assert.equal(access.tier, "pro");
  assert.equal(access.milestoneLimit, Number.POSITIVE_INFINITY);
  assert.equal(access.canExport, true);
  assert.deepEqual(entitlements.selectMilestones(rows, access).map(row => row.index), [1, 2, 3, 4, 5]);
});
test("Architect + Audit unlocks exactly four milestones and project exports", () => {
  const access = entitlements.resolve(null, { plan: "architect_audit", status: "active" });
  assert.equal(access.tier, "architect_audit");
  assert.equal(access.milestoneLimit, 4);
  assert.equal(access.canExport, true);
  assert.deepEqual(entitlements.selectMilestones(rows, access).map(row => row.index), [1, 2, 3, 4]);
});
test("Expired and unrelated service sessions do not grant project access", () => {
  assert.equal(entitlements.resolve(null, { plan: "architect_audit", status: "expired" }).tier, "free");
  assert.equal(entitlements.resolve(null, { plan: "other", status: "active" }).tier, "free");
  assert.equal(entitlements.resolve({ ok: true, status: "expired" }, null).tier, "free");
});
