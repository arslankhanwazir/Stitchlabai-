# Architect + Audit ($249) — Delivery Playbook

This playbook defines what StitchLab AI must deliver for every approved Architect + Audit project. The commercial contract stays unchanged: **$249 once per project, four milestone specifications unlocked, plus professional engineering services.** It is not a Pro Studio subscription.

## 1. Customer promise and acceptance

The customer receives five deliverable groups:

1. **Four milestone specifications.** The first four milestones from the customer-approved workplan are available in Workplan Studio and included in project ZIP and PDF exports. Each includes extracted scope, tasks, draft EARS acceptance criteria, platform constraints, security guidance and a verification gate. A human reviewer checks extraction and clarifies ambiguous requirements before treating the pack as approved.
2. **Senior architect review.** A written architecture review covering scope, assumptions, dependencies, system boundaries, data flows, integration points, operational concerns and decisions requiring client approval.
3. **Custom backend/n8n and API contract setup.** The agreed project receives a versioned API contract (OpenAPI where appropriate), documented endpoints, request/response schemas, authentication and authorization expectations, errors, idempotency/retry rules and a working agreed backend or automation slice. n8n is used where it fits, not added just to claim tool usage.
4. **Application security and bug audit.** A scoped evidence-backed report with reproducible findings, severity, affected component, impact, recommended fix and retest result. Automated scanner output is triaged by a human; scanner output alone is not an audit.
5. **One-to-one handoff.** A call with a concise handoff pack, architecture/API artefacts, workflow notes, test evidence, unresolved risks, operating instructions and next actions.

The $249 scope covers **one project** and the **first four milestones**. It does not include unlimited milestones, unlimited uploads, ongoing support, production hosting, app-store submission, a penetration-test certification or unlimited development. Anything outside the approved scope requires a separately agreed change.

## 2. Intake gate — do not start until access and scope are clear

At kickoff, capture:

- Approved workplan and the first-four-milestone boundary.
- Product owner, technical contact, decision-maker and communication channel.
- Platforms, frameworks, deployment target, environments and current architecture.
- Repository URL and read-only access, or an agreed encrypted/sanitized archive transfer.
- API documentation, integration list, data model, deployment notes and known defects.
- A staging environment and test accounts containing synthetic or anonymized data.
- Explicit written authorization for dynamic testing, including target hostnames, allowed test window, rate limits and excluded systems.
- A list of secrets/integrations represented by placeholders. **Never request passwords, private keys, production tokens or real customer data in ordinary email or a public issue.**

If the customer cannot provide repository access or a sanitized source archive, record that dependency. A source-code security review cannot honestly be marked complete without access to the code being reviewed. If no staging environment exists, dynamic testing is marked not run, not passed.

## 3. Workplan and four-milestone specification

1. Preserve the source workplan and record its filename, version/date and SHA-256 checksum.
2. Import the PDF or supported ZIP workplan bundle in Workplan Studio. Confirm milestone titles and tasks against the original.
3. Extract requirements into a traceability register with stable IDs such as REQ-001, source reference/page, milestone, owner (where known), acceptance draft, verification hint and review state.
4. For each of the first four milestones, produce:
   - Objective, in-scope work and explicit non-goals.
   - Requirements and dependencies.
   - EARS-style acceptance drafts, with measurable values added or confirmed by the owner.
   - Positive, negative, boundary and recovery-path tests.
   - Platform security, privacy, accessibility and release constraints where relevant.
   - Definition of Done and evidence expected at sign-off.
5. Produce a decision log for ambiguities, conflicts and assumptions. Do not resolve material product decisions by silently inventing behaviour.
6. Compare the four specifications to the source and record missed, duplicated, conflicting or untestable requirements.

Workplan Studio's deterministic EARS drafting and local quality checklist are accelerators, not evidence that a requirement is correct or that architecture is approved.

## 4. Architecture and backend/API delivery

Deliver the smallest coherent architecture that satisfies the approved requirements.

- Create system context and container diagrams using Mermaid where useful; identify trust boundaries, sensitive data, external services and operational actors.
- Record material decisions as short Architecture Decision Records: context, options, decision, consequences and owner approval.
- Define data flows and identify personal/sensitive data, retention, deletion, encryption and access-control expectations.
- Define API resources, schemas, authentication, authorization, validation, error responses, pagination, idempotency, rate limits, retries, timeouts, webhook signatures and versioning as applicable.
- Store the API description as a version-controlled openapi.yaml. The current OpenAPI specification is 3.2.1; use it where the chosen tooling supports it, otherwise use the newest version supported consistently by the customer's toolchain and state that choice.
- Implement the agreed backend or n8n workflow slice. Add tests for success, validation failure, unauthorized access, duplicate requests, upstream timeout, retry and recovery where relevant.
- Keep secrets in the client's approved secret store. Use environment variable names and placeholders in handoff artefacts; never put secret values in generated bundles.

### n8n licensing boundary

The n8n self-hosted Community Edition is under the Sustainable Use License, not an OSI open-source license. Its official FAQ permits an agency to build and run workflows for clients on the agency's own instance when clients connect their own accounts and cannot access the workflow editor or change workflow logic. A client-facing product that lets customers create/configure workflows, white-labels n8n, or hosts n8n as a service may require a commercial license. For a client-owned deployment, install/manage n8n in the client's own environment and have the client choose the license/plan that applies. Check n8n's current terms for the exact delivery model before quoting or deploying.

## 5. Security and bug audit — recommended free/local toolchain

Use the customer's approved target, version-control commit and test environment. Pin tool versions in the report and preserve raw machine-readable output.

| Tool | Use in the engagement | Practical boundary |
|---|---|---|
| **Semgrep Community Edition** | Local static analysis for supported languages and security-rule patterns. | Free Community Edition and community rules; findings need manual validation and coverage varies by language/rule. |
| **Trivy** | Local filesystem scan for dependency vulnerabilities, misconfiguration, secrets and license signals; export JSON/SBOM evidence. | Findings depend on supported ecosystems, lockfiles and configured scanners. Check allowlists and false positives. |
| **Google OSV-Scanner** | Dependency vulnerability checks against OSV advisories; optional dependency-license summary/allowlist review. | Use a freshly updated database. Offline mode is available after its database has been downloaded; it avoids sending project/dependency data during the offline scan. |
| **OWASP ZAP Automation Framework** | Passive scan and, with explicit authorization, controlled active testing against staging. | Do not point active scans at production or third-party systems without written permission and defined limits. |
| **Schemathesis** | Property-based tests derived from the OpenAPI contract; exercise validation, edge cases and multi-step API behaviour. | Requires an accurate schema and a safe test target; never run destructive tests against live customer data. |
| **OWASP ASVS 5.0.0** | Human verification checklist and acceptance reference for application security controls. | Apply controls appropriate to system risk and agreed assurance level; do not call the result an OWASP certification. |

Suggested local commands (adapt to installed tool versions and project type):

    # Static analysis — local source tree
    semgrep --config=auto --json --output reports/semgrep.json .

    # Vulnerabilities, misconfiguration, secrets and license signals
    trivy fs --scanners vuln,misconfig,secret,license --format json --output reports/trivy.json .

    # Dependency advisories; use the current OSV-Scanner v2 CLI
    osv-scanner scan -r .

    # License inventory; agree a permitted-license policy with the client first
    osv-scanner --licenses .

    # CycloneDX SBOM where supported by the installed Trivy version
    trivy fs --format cyclonedx --output reports/sbom.cdx.json .

For an OpenAPI-described API, run Schemathesis against a staging base URL after checking the spec, authentication setup and test-data isolation. Record the exact command/version and result. If an installed version uses different CLI syntax, use its current official documentation rather than copying a stale command.

### Human audit checklist

- Authentication, session lifecycle, access control and IDOR/BOLA.
- Input validation, injection, output encoding and file upload handling.
- Secret exposure, debug endpoints, CORS, security headers and TLS assumptions.
- Rate limiting, abuse cases, replay, idempotency and webhook verification.
- Sensitive data collection, logging, retention, access and deletion.
- Dependency vulnerabilities, unmaintained packages and license compatibility.
- Business logic and state-transition bugs.
- Error handling, retry, timeout, partial failure, rollback and recovery.
- Backup/restore, monitoring, deployment configuration and release rollback.
- Mobile-specific secure storage, deep links, permissions and platform privacy requirements where relevant.

Severity must be based on exploitability, impact, affected data and exposure. For every finding record: ID, severity, component, file/endpoint and line or evidence, preconditions, steps to reproduce, impact, recommended fix, owner, status and retest evidence. Do not report a tool alert as a confirmed vulnerability until it has been triaged.

## 6. Fix, retest and acceptance gates

- Separate confirmed findings from suspected issues and informational hardening recommendations.
- Agree which findings are in the $249 scope and which require customer approval or change control.
- Apply only authorized changes; do not silently rewrite unrelated architecture.
- Re-run focused tests and affected security checks after fixes.
- Record passed, failed, blocked and not-run checks distinctly.
- Handoff is ready only when the four specifications, architecture/API artefacts, scoped implementation, audit report, retest status and handoff notes are assembled. Any unresolved Critical/High issue must be prominently disclosed and accepted by the customer in writing before project closure.

A clean automated scan does not prove the absence of vulnerabilities. No guarantee of bug-free software, regulatory compliance or certification is made by this process.

## 7. Final customer handoff pack

Deliver a versioned package containing, as applicable:

- 01-Executive-Summary.pdf
- 02-Four-Milestone-Specifications.md
- 03-Requirements-Traceability.csv
- 04-Architecture/ (Mermaid source, decision records and approved diagrams)
- 05-API/openapi.yaml plus examples
- 06-Automation/ (n8n workflow export/documentation and deployment notes, credentials removed)
- 07-Security-Audit.pdf and a machine-readable findings file
- 08-Test-Evidence/ (commands, versions, reports, screenshots/log excerpts with secrets redacted)
- 09-Operations-and-Handoff.md (environment variables by name, deployment/rollback, monitoring, owners and next actions)

Hold the one-to-one handoff call, walk through the first four milestones and report, explain how to run services and tests, transfer ownership of artefacts, record questions and obtain sign-off.

## 8. Delivery status language

- **Not started** — no work or evidence exists yet.
- **In progress** — work is underway; output is a draft.
- **Ready for client review** — prepared, but client decisions or acceptance remain.
- **Complete** — required artefact/test exists and has been reviewed.
- **Blocked** — required access, data, decision or environment is missing.
- **Not applicable / Not run** — explain why; never treat this as a pass.

The active-plan card means the paid service is activated. It does not by itself mean architecture, implementation, testing or audit work is complete.

## Reference sources

- OWASP ASVS stable release and downloads: https://asvs.owasp.org/ and https://asvs.owasp.org/downloads/
- OWASP ZAP Automation Framework: https://www.zaproxy.org/docs/automate/automation-framework/
- Semgrep Community Edition: https://semgrep.dev/products/community-edition/
- Trivy filesystem scanning: https://trivy.dev/docs/latest/target/filesystem/
- Google OSV-Scanner usage and license scanning: https://google.github.io/osv-scanner/usage/ and https://google.github.io/osv-scanner/usage/license-scanning/
- OSV-Scanner offline mode: https://google.github.io/osv-scanner/usage/offline-mode/
- Schemathesis: https://schemathesis.readthedocs.io/en/stable/
- OpenAPI Specification 3.2.1: https://spec.openapis.org/oas/v3.2.1.html
- n8n license FAQ: https://support.n8n.io/article/can-i-use-your-license-for-my-use-case
- GitHub Spec Kit process reference: https://github.github.com/spec-kit/
