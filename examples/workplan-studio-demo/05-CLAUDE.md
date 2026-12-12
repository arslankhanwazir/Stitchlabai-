# QuickFix Mobile - Claude Code Handoff (Synthetic Sample)

This is a fictional downstream handoff example, not a real codebase specification.

## Product intent
Build an iOS and Android customer app for creating an appliance repair request, selecting a backend-provided visit window and viewing the status of the customer's own requests.

## Source of truth
- `01-sample-mobile-app-workplan.pdf` is the fictional source workplan.
- `02-milestones.md` contains the draft milestone breakdown.
- `03-ears-acceptance-criteria.md` contains draft criteria.
- `04-traceability.csv` maps requirement IDs to criteria and verification.
- If documents conflict, stop and ask; do not silently choose.

## Implementation boundaries
- Work only on the milestone explicitly assigned by the human reviewer.
- Do not implement payments, live GPS, chat/SMS, technician app, admin console, inventory, production integrations, app-store submission or analytics dashboards.
- Do not invent backend endpoint names, schemas, status values, authentication settings or business policies.
- Availability and request status must come from the backend.

## Security
- Never log passwords, access tokens or full service addresses.
- Never hard-code production secrets in the mobile app.
- Do not treat client-side filtering as authorization; ownership must be enforced server-side.
- Do not blindly retry a request after an ambiguous timeout. Follow an approved idempotency or status-check contract.

## Working method
1. Read the source workplan, milestone breakdown, criteria and traceability register.
2. List unresolved questions and dependencies before implementation.
3. Propose a plan scoped to the assigned milestone.
4. Implement only after human approval of assumptions and plan.
5. Add tests for each acceptance criterion and negative/error path.
6. Report requirement IDs covered, criteria tested, gaps and deviations.

## Definition of done
Every implemented requirement maps to acceptance criteria; automated tests cover applicable success, validation, error, authorization and timeout behavior; no scope is added without approval; unresolved decisions are documented rather than marked complete.
