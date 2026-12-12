# QuickFix Mobile - Draft EARS Acceptance Criteria

> Fictional sample. Criteria must be reviewed against approved API and product contracts.

| ID | Requirement | Draft acceptance criterion | Verification idea |
|---|---|---|---|
| AC-001 | REQ-001 | When a visitor submits valid registration details, the system shall send the request to the approved authentication endpoint and show success only after a successful response. | API success/failure tests |
| AC-002 | REQ-001, REQ-005 | If a required registration field is missing or invalid, the system shall block submission and show a field-specific message. | Form validation tests |
| AC-003 | REQ-002 | When an authenticated customer selects Sign out, the system shall end the approved session and return to an unauthenticated screen. | Auth integration test |
| AC-004 | REQ-003 | While the profile is displayed, the system shall show the name and email returned by the profile service. | Mocked profile response |
| AC-005 | REQ-004 | When the customer saves a valid display-name change, the system shall submit the new name and display the confirmed value after a successful response. | Profile API test |
| AC-006 | REQ-006 | When a customer starts a repair request, the system shall collect appliance category, issue description and service address before allowing review. | Form requirement test |
| AC-007 | REQ-007, REQ-008 | When the booking screen requests visit windows, the system shall display only options returned as available by the backend. | Availability API test |
| AC-008 | REQ-009 | When the customer proceeds to confirmation, the system shall show appliance, issue, address and selected visit window before submission. | Review flow test |
| AC-009 | REQ-010 | When the customer confirms a reviewed request, the system shall submit once and show the backend reference only after success. | Submission contract test |
| AC-010 | REQ-011 | If the selected window becomes unavailable before submission, the system shall explain the conflict and require a new selection. | Conflict response test |
| AC-011 | REQ-011 | If submission outcome is ambiguous due to timeout, the system shall not blindly create a second request; it shall follow an approved status-check or idempotency contract. | Timeout/idempotency test |
| AC-012 | REQ-012 | When an authenticated customer opens the request list, the system shall request and display only requests authorized for that customer. | Authorization integration test |
| AC-013 | REQ-013 | When a customer opens a request detail, the system shall load it from the backend and handle unauthorized/not-found responses without exposing another customer's data. | Negative authorization test |
| AC-014 | REQ-014 | While request detail is visible, the system shall display the status returned by the backend and shall not infer status from local timestamps. | Status mapping test |
| AC-015 | REQ-015 | While a request list or detail is loading, empty or failed, the system shall present the matching loading, empty or retryable error state. | UI state coverage |
| AC-016 | Cross-cutting | If logging captures an authentication or request event, the system shall not include passwords, access tokens or full service addresses. | Log inspection |
| AC-017 | Cross-cutting | If request detail is fetched for a customer who does not own it, the server shall deny access regardless of client-side filtering. | Backend authorization test |

## Gaps that must not be guessed
Password policy, MFA, token expiry/refresh, API routes and schemas, appliance categories, field lengths, address validation, cancellation/rescheduling rules, status values/transitions, supported OS versions and accessibility target.
