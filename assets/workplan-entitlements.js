(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.WorkplanEntitlements = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function resolve(proSubscription, auditService) {
    const proActive = Boolean(proSubscription && proSubscription.ok === true && proSubscription.status === "active");
    if (proActive) return Object.freeze({ tier: "pro", label: "Pro Studio Pass", milestoneLimit: Number.POSITIVE_INFINITY, canExport: true, canViewAllMilestones: true });
    const auditActive = Boolean(auditService && auditService.plan === "architect_audit" && auditService.status === "active");
    if (auditActive) return Object.freeze({ tier: "architect_audit", label: "Architect + Audit", milestoneLimit: 4, canExport: true, canViewAllMilestones: false });
    return Object.freeze({ tier: "free", label: "Free Builder", milestoneLimit: 1, canExport: false, canViewAllMilestones: false });
  }
  function selectMilestones(milestones, entitlement) {
    const rows = Array.isArray(milestones) ? milestones : [];
    const limit = entitlement && Number.isFinite(entitlement.milestoneLimit) ? Math.max(0, entitlement.milestoneLimit) : rows.length;
    return rows.slice(0, limit);
  }
  return Object.freeze({ resolve, selectMilestones });
});
