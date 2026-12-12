# QuickFix Mobile - Codex / Coding-Agent Handoff (Synthetic Sample)

This is a fictional example. Review requirements and API contracts before implementation.

## Required reading
1. `01-sample-mobile-app-workplan.pdf`
2. `02-milestones.md`
3. `03-ears-acceptance-criteria.md`
4. `04-traceability.csv`

## Scope
Customer-facing iOS/Android app: account/profile (M1), repair request and visit-window booking (M2), customer request status (M3). Implement only the milestone assigned by the human reviewer.

## Non-goals
Payments, GPS tracking, messaging/chat, technician app, admin console, inventory, production integrations, app-store release and analytics dashboards.

## Do not guess
Authentication provider/session refresh, API routes and schemas, appliance categories, address validation, cancellation/rescheduling, status enumeration and minimum OS versions remain open. Stop and ask when a missing contract blocks safe implementation.

## Security
- No secrets in source code.
- Do not log credentials, tokens or full service addresses.
- Server must authorize request ownership; client filtering is not a security boundary.
- Do not issue blind duplicate submissions after timeouts.

## Verification
Map tests to AC-001 through AC-017. Include validation, API failures, conflict responses, timeout/idempotency, ownership denial, loading, empty and retryable-error states.

## Completion report
State milestone, requirements, acceptance criteria, tests executed, failures, assumptions, deferred questions and deviations from source. Never claim a criterion passes without a test result.
