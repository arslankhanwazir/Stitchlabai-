# Architect + Audit — Client Report Template

> Client-specific report. Replace all bracketed placeholders. Do not publish this template with fictitious findings or unverified results.

## Engagement details

- Client / project: [Name]
- Project reference: [SL-XXXXXXXX]
- Reviewed repository or archive: [URL / archive filename]
- Commit / source checksum: [SHA]
- Environment: [staging / local / other]
- Review window: [dates and timezone]
- Reviewer: [name and role]
- Scope approved by: [client decision-maker]
- Explicit testing authorization: [reference and scope]

## Executive summary

[Plain-language summary of what was reviewed, principal risks, what was changed, what was not reviewed and decisions required.]

## Scope and limitations

### Included
- [Four milestone specs]
- [Architecture / backend / API]
- [n8n workflow, if applicable]
- [Security and bug review]
- [Retest / handoff]

### Excluded or unavailable
- [Unavailable repository areas, production systems, integrations, user roles or cloud configurations]
- [Testing not performed and why]

## Four milestone specification summary

| Milestone | Objective | Key requirements | Acceptance owner | Review state |
|---|---|---|---|---|
| 1 | [Objective] | [IDs] | [Owner] | [Draft / reviewed / approved] |
| 2 | [Objective] | [IDs] | [Owner] | [Draft / reviewed / approved] |
| 3 | [Objective] | [IDs] | [Owner] | [Draft / reviewed / approved] |
| 4 | [Objective] | [IDs] | [Owner] | [Draft / reviewed / approved] |

## Architecture and API

- Context/container diagram: [path]
- Decisions / ADRs: [paths]
- OpenAPI file and version: [path/version]
- Authentication and authorization model: [summary]
- Data classification and data-flow notes: [summary]
- Backend/n8n deliverable: [path, runtime, deployment owner]
- Operational and failure/recovery notes: [summary]

## Security and bug findings

| Finding ID | Severity | Component / evidence | Reproduction summary | Impact | Recommendation | Status / retest |
|---|---|---|---|---|---|---|
| [SEC-001] | [Critical/High/Medium/Low/Info] | [File/route/line] | [Steps] | [Impact] | [Fix] | [Open/Fixed/Retested/Accepted] |

### Checks performed

| Check | Tool/version or manual method | Target | Result | Evidence |
|---|---|---|---|---|
| Static analysis | [Semgrep version/rules] | [Source commit] | [Result] | [report path] |
| Dependency vulnerabilities | [Trivy/OSV version] | [Lockfiles] | [Result] | [report path] |
| Secrets / configuration | [Trivy/manual] | [Source/config] | [Result] | [report path] |
| API contract | [Schemathesis version] | [Staging URL] | [Result] | [report path] |
| Dynamic testing | [ZAP version/profile] | [Authorized staging target] | [Result / not run] | [report path] |
| Manual controls | [OWASP ASVS 5.0.0 references] | [Scope] | [Result] | [checklist path] |

## Remediation and retest

[Record each agreed fix, commit, test command, before/after result and remaining risk.]

## Residual risks and client decisions

- [Risk, impact, owner, due date, acceptance status]
- [Blocked item and dependency]
- [Decision required]

## Handoff checklist

- [ ] Four milestone specifications reviewed.
- [ ] Requirements traceability register delivered.
- [ ] Architecture and API artefacts delivered.
- [ ] Backend/n8n scope and operating notes handed over.
- [ ] Security findings and raw evidence delivered.
- [ ] Retest results and unresolved issues explained.
- [ ] Secret values excluded and secure transfer method confirmed.
- [ ] One-to-one handoff call held.
- [ ] Client owner and next actions recorded.
- [ ] Customer acceptance / requested changes recorded.

## Final status

[Complete / Ready for client review / Blocked / Partially complete]

This report records the scope and checks actually performed. It is not a guarantee that the application is free of defects or vulnerabilities, a penetration-testing certificate, or a regulatory compliance certification.
