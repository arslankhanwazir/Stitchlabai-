# QuickFix Mobile - Milestone Breakdown

> Fictional sample derived from the accompanying workplan PDF. Human review required.

## M1 - Account and profile
**Outcome:** Customer can register, sign in, sign out and maintain basic profile information.

- REQ-001: Register with email and password.
- REQ-002: Sign in and sign out using the approved backend session mechanism.
- REQ-003: View profile data returned by the backend.
- REQ-004: Edit display name; email changes are out of scope.
- REQ-005: Validate required fields and show field-specific errors.

**Dependency:** Approved authentication API contract and validation rules.

## M2 - Repair request and booking
**Outcome:** A signed-in customer can submit a repair request against a backend-provided visit window.

- REQ-006: Enter appliance category, issue description and service address.
- REQ-007: Retrieve available visit windows from the backend.
- REQ-008: Display only visit windows returned as available.
- REQ-009: Review all request details before submission.
- REQ-010: Submit once and show the backend request reference after success.
- REQ-011: Handle unavailable windows and recoverable errors without duplicate submission.

**Dependencies:** Address validation rules, availability API, request creation API, safe retry / idempotency contract.

## M3 - Request status
**Outcome:** Customer can inspect their own submitted requests and backend-reported status.

- REQ-012: List requests belonging to the authenticated customer.
- REQ-013: View details for a selected customer-owned request.
- REQ-014: Render status from the backend, not local inference.
- REQ-015: Provide loading, empty and retryable error states.

**Dependencies:** Request list/detail APIs, server-side authorization, approved status enumeration and display labels.

## Cross-cutting constraints
- Do not log passwords, tokens or full service addresses.
- Do not hard-code production secrets in the mobile client.
- Server-side ownership checks are required for request reads.
- Do not retry an ambiguous submission blindly; use an approved idempotency or status-check strategy.
- Availability and status must come from the backend.

## Explicit exclusions
Payments, live GPS, chat/SMS, technician app, admin console, inventory, production integrations, store submission and analytics dashboards.

## Decisions still required
Authentication/session refresh; appliance categories and required fields; cancellation/rescheduling policy; allowed status values and labels; address validation; minimum supported OS versions.
