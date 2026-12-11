"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),E=require("../assets/workplan-engine.js");
test("milestone headings",()=>{const r=E.parseWorkplan("Milestone 1: Authentication\n- Build login screen\n- Add OTP verification\nMilestone 2 — Dashboard\n- Show wallet balance");assert.equal(r.length,2);assert.equal(r[0].tasks.length,2);});
test("markdown headings and numbered subsections",()=>{const r=E.parseWorkplan("# Authentication\n1.1 Sign in\n- Validate the login form\n## Notifications\n- Send push alerts");assert.equal(r.length,2);assert.equal(r[0].tasks.length,2);});
test("table grouping",()=>{const r=E.parseWorkplan("Milestone | Feature | Requirement | Owner\n1 | Authentication | Support biometric login | Mobile team\n1 | Authentication | Add session expiry | Backend team\n2 | Payments | Handle declined cards | Payments team");assert.equal(r.length,2);assert.equal(r[0].tasks.length,2);assert.match(r[0].tasks[0],/requirement: Support biometric login/i);});
test("unstructured fallback",()=>{const r=E.parseWorkplan("Customer profile\n- Edit contact details\n- Upload identity document");assert.equal(r.length,1);assert.equal(r[0].tasks.length,3);});
test("PDF coordinate reconstruction",()=>{const s=E.reconstructPdfLines([{str:"Milestone",transform:[1,0,0,10,10,700],width:45},{str:"Feature",transform:[1,0,0,10,180,700],width:35},{str:"1",transform:[1,0,0,10,10,680],width:5},{str:"Login",transform:[1,0,0,10,180,680],width:25}]);assert.match(s,/Milestone\s+\|\s+Feature/);assert.match(s,/1\s+\|\s+Login/);});
test("EARS type classification",()=>{assert.equal(E.classifyRequirement("When a customer submits the form, validate the email"),"event-driven");assert.equal(E.classifyRequirement("While the device is offline, queue the update"),"state-driven");assert.equal(E.classifyRequirement("Where biometric login is enabled, allow fingerprint sign-in"),"optional-feature");assert.equal(E.classifyRequirement("If the OTP is invalid, reject the attempt"),"unwanted-behaviour");});
test("requirement-specific acceptance and verification",()=>{const a=E.buildAcceptanceDraft("When a user submits a valid login form, authenticate the user"),b=E.buildAcceptanceDraft("Upload a PDF workplan and extract milestone headings");assert.match(a.criteria,/WHEN a user submits a valid login form/i);assert.match(a.criteria,/authenticate the user/i);assert.match(b.criteria,/THE SYSTEM SHALL upload a PDF/i);assert.notEqual(a.criteria,b.criteria);assert.match(b.verification,/unsupported/i);});
test("fuzzy sign-in/login duplicate",()=>{const r=E.findPotentialDuplicates([{id:"1",requirement:"Allow users to sign in securely"},{id:"2",requirement:"Allow users to login securely"},{id:"3",requirement:"Display order history"}]);assert.equal(r.length,1);assert.equal(r[0].first.id,"1");assert.equal(r[0].duplicate.id,"2");assert.ok(r[0].score>=.76);});

test("preserves the requirement's implementation verb in acceptance drafts",()=>{
 const build=E.buildAcceptanceDraft("Build a biometric login screen");
 const create=E.buildAcceptanceDraft("Create a payment confirmation flow");
 assert.match(build.criteria,/THE SYSTEM SHALL build a biometric login screen/i);
 assert.match(create.criteria,/THE SYSTEM SHALL create a payment confirmation flow/i);
});
test("keeps slightly offset text fragments on the same visual PDF row",()=>{
 const s=E.reconstructPdfLines([
  {str:"Milestone",transform:[1,0,0,10,10,700],width:45},
  {str:"Feature",transform:[1,0,0,10,180,699],width:35},
  {str:"1",transform:[1,0,0,10,10,680],width:5},
  {str:"Login",transform:[1,0,0,10,180,681],width:25}
 ]);
 assert.match(s,/Milestone\s+\|\s+Feature/);
 assert.match(s,/1\s+\|\s+Login/);
});

test("ZIP markdown document title and metadata do not become a fake milestone",()=>{
 const source=[
  "# ZIP source: workplan.md",
  "## StitchLab Live Test Project — Six Milestones",
  "",
  "Project: StitchLab Live QA Wallet",
  "Platform: Flutter mobile application",
  "Owner: QA Test Owner",
  "",
  "## Milestone 1: Discovery and requirements",
  "- Confirm user roles and account registration requirements.",
  "## Milestone 2: UX and onboarding",
  "- Design onboarding and identity verification screens.",
  "## Milestone 3: Backend and API contracts",
  "- Define account and wallet API resources.",
  "## Milestone 4: Wallet and payments",
  "- Display account balance and transaction history.",
  "## Milestone 5: Notifications and analytics",
  "- Notify users about transaction status changes.",
  "## Milestone 6: Release and handoff",
  "- Prepare release notes and rollback steps."
 ].join("\n");
 const rows=E.parseWorkplan(source);
 assert.equal(rows.length,6);
 assert.equal(rows[0].title,"Milestone 1: Discovery and requirements");
 assert.equal(rows[5].title,"Milestone 6: Release and handoff");
});

test("StitchLab exported PDF counts only unique explicit milestones, not spec sections or repeated handoff content",()=>{
 const source=[
  "NovaPay Mobile Wallet — Agent Spec & Client Pack",
  "Generated by StitchLab AI | iOS + Android Dual | Claude Code",
  "# CLAUDE.md — NovaPay Mobile Wallet",
  "## Project Context",
  "- Platform: iOS + Android Dual",
  "## Engineering Boundaries",
  "- Preserve the approved architecture.",
  "## Security & Release Gates",
  "- Never commit credentials.",
  "## Verification",
  "- Run unit tests.",
  "## Milestone 1: Discovery and requirements — NovaPay Mobile Wallet",
  "### Scope",
  "- Confirm user roles and account registration requirements.",
  "### Requirement-specific EARS-style Acceptance Drafts",
  "- THE SYSTEM SHALL define wallet balance terminology.",
  "### Strict Non-Goals (Out of Scope)",
  "- Do not add unrelated features.",
  "### Security & Store Gate",
  "- Do not hardcode secrets.",
  "### Verification Gate",
  "- Run unit tests.",
  "## Milestone 2: UX and onboarding — NovaPay Mobile Wallet",
  "### Scope",
  "- Design onboarding screens.",
  "## Milestone 3: Backend and API contracts — NovaPay Mobile Wallet",
  "### Scope",
  "- Define wallet API resources.",
  "## Milestone 4: Wallet and payments — NovaPay Mobile Wallet",
  "### Scope",
  "- Display account balance and transaction history.",
  "CLIENT HANDOFF & SIGN-OFF PACK",
  "CLIENT MILESTONE BRIEF — NovaPay Mobile Wallet",
  "Milestone 1: Discovery and requirements",
  "- Duplicate handoff copy must not be imported again.",
  "Milestone 2: UX and onboarding",
  "- Duplicate handoff copy must not be imported again.",
  "WORKPLAN QUALITY REVIEW",
  "# Workplan Quality Review — NovaPay Mobile Wallet",
  "## Coverage checks",
  "## Clarity issues",
  "FINAL PROJECT ACCEPTANCE"
 ].join("\n");
 const rows=E.parseWorkplan(source);
 assert.equal(rows.length,4);
 assert.deepEqual(rows.map(row=>row.title),[
  "Milestone 1: Discovery and requirements — NovaPay Mobile Wallet",
  "Milestone 2: UX and onboarding — NovaPay Mobile Wallet",
  "Milestone 3: Backend and API contracts — NovaPay Mobile Wallet",
  "Milestone 4: Wallet and payments — NovaPay Mobile Wallet"
 ]);
 assert.ok(rows[0].tasks.some(task=>/Confirm user roles/.test(task)));
 assert.ok(!rows[0].tasks.some(task=>/Duplicate handoff copy/.test(task)));
 assert.ok(rows.every(row=>!/^Scope$|^Engineering Boundaries$|^Verification$/.test(row.title)));
});

test("repeated numbered milestone headings are deduplicated even without a Studio handoff marker",()=>{
 const rows=E.parseWorkplan([
  "## Milestone 1: Discovery",
  "- Define user roles.",
  "## Milestone 2: Design",
  "- Create onboarding screens.",
  "## Milestone 1: Discovery — NovaPay",
  "- Repeated client handoff text."
 ].join("\n"));
 assert.equal(rows.length,2);
 assert.equal(rows[0].title,"Milestone 1: Discovery");
 assert.ok(!rows[0].tasks.some(task=>/Repeated client handoff/.test(task)));
});

test("re-importing a StitchLab PDF keeps only original Scope tasks for each real milestone",()=>{
 const source=[
  "NovaPay Mobile Wallet — Agent Spec & Client Pack",
  "Generated by StitchLab AI | iOS + Android Dual | Claude Code",
  "# CLAUDE.md — NovaPay Mobile Wallet",
  "## Project Context",
  "- Platform: iOS + Android Dual",
  "## Engineering Boundaries",
  "- Preserve the approved architecture.",
  "## Security & Release Gates",
  "- Never commit credentials.",
  "## Verification",
  "- Run unit tests.",
  "## Milestone 1: Discovery and requirements — NovaPay Mobile Wallet",
  "**Agent:** Claude Code | **Stack:** iOS + Android Dual",
  "### Scope",
  "1. Confirm user roles and account registration requirements.",
  "2. Define wallet balance and transaction terminology.",
  "3. Document acceptance criteria and non-goals.",
  "### Requirement-specific EARS-style Acceptance Drafts",
  "- THE SYSTEM SHALL confirm user roles and account registration requirements.",
  "- Verification: Test valid identity and verify protected data remains",
  "inaccessible.",
  "- Owner review: add measurable limits before implementation.",
  "### Strict Non-Goals (Out of Scope)",
  "- Do NOT add unrelated features.",
  "### Security & Store Gate",
  "- Never hardcode secrets.",
  "### Verification Gate",
  "- Run unit and UI tests.",
  "## Milestone 2: UX and onboarding — NovaPay Mobile Wallet",
  "**Agent:** Claude Code | **Stack:** iOS + Android Dual",
  "### Scope",
  "1. Design onboarding and identity verification screens.",
  "2. Provide validation and accessible error states.",
  "3. Confirm navigation for signed-in and signed-out users.",
  "### Requirement-specific EARS-style Acceptance Drafts",
  "- THE SYSTEM SHALL design onboarding and identity verification screens.",
  "### Verification Gate",
  "- Run unit and UI tests.",
  "## Milestone 3: Backend and API contracts — NovaPay Mobile Wallet",
  "### Scope",
  "1. Define account and wallet API resources.",
  "2. Document authentication, authorization, and error responses.",
  "3. Add idempotency rules for transaction requests.",
  "### Security & Store Gate",
  "- Never hardcode secrets.",
  "## Milestone 4: Wallet and payments — NovaPay Mobile Wallet",
  "### Scope",
  "1. Display account balance and transaction history.",
  "2. Submit a payment request with confirmation.",
  "3. Handle failed, pending, and duplicate transactions.",
  "### Requirement-specific EARS-style Acceptance Drafts",
  "- THE SYSTEM SHALL submit a payment request with confirmation.",
  "CLIENT HANDOFF & SIGN-OFF PACK",
  "CLIENT MILESTONE BRIEF — NovaPay Mobile Wallet",
  "Milestone 1: Discovery and requirements",
  "- Duplicate handoff copy must not be imported.",
  "WORKPLAN QUALITY REVIEW",
  "# Workplan Quality Review — NovaPay Mobile Wallet",
  "## Coverage checks",
  "FINAL PROJECT ACCEPTANCE"
 ].join("\n");
 const rows=E.parseWorkplan(source);
 assert.equal(rows.length,4);
 assert.deepEqual(rows.map(row=>row.tasks.length),[3,3,3,3]);
 assert.deepEqual(rows[0].tasks,[
  "Confirm user roles and account registration requirements.",
  "Define wallet balance and transaction terminology.",
  "Document acceptance criteria and non-goals."
 ]);
 assert.ok(rows[0].tasks.every(task=>!/(THE SYSTEM SHALL|Verification:|Owner review:|Agent:|hardcode secrets)/i.test(task)));
 assert.ok(rows[1].tasks.every(task=>!/(EARS|Run unit|Agent:)/i.test(task)));
 assert.ok(!rows[0].tasks.some(task=>/Duplicate handoff/.test(task)));
});



test("generated handoff boilerplate does not falsely satisfy release or ownership evidence",()=>{
 const source=[
  "## Security & Release Gates",
  "- Enforce iOS Keychain and Android Keystore parity.",
  "## Verification Gate",
  "- Run unit and UI tests.",
  "- Owner review: add measurable limits, expected values or failure rules before implementation.",
  "CLIENT MILESTONE BRIEF",
  "Reviewed by: ______________________________",
  "Date: _____________________________________",
  "This handoff is a project review draft. Acceptance, scope and release readiness must be confirmed by stakeholders.",
  "## Strict Non-Goals (Out of Scope)",
  "- Do not invent unrelated features.",
  "## Requirement-specific EARS-style Acceptance Drafts",
  "- THE SYSTEM SHALL define account and wallet API resources.",
  "- Test failure and recovery behaviour against the API contract."
 ].join("\n");
 const checks=E.reviewCoverage(source,4,12);
 assert.equal(checks.length,9);
 assert.equal(checks.find(c=>c.key==="release").ok,false);
 assert.equal(checks.find(c=>c.key==="ownership").ok,false);
 assert.equal(checks.filter(c=>c.ok).length,7);
});

test("concrete release operations and owner metadata count as evidence",()=>{
 const source=[
  "Deployment: staging and production environments.",
  "Rollback: restore the previously approved release.",
  "Monitoring: track service errors and crash reports.",
  "Store submission: prepare TestFlight and Play Console releases.",
  "Owner: Mobile Engineering Team",
  "Priority: High",
  "Due date: 2026-12-30"
 ].join("\n");
 const checks=E.reviewCoverage(source,2,6);
 assert.equal(checks.find(c=>c.key==="release").ok,true);
 assert.equal(checks.find(c=>c.key==="ownership").ok,true);
});

test("one generic release word and placeholder ownership fields are not enough",()=>{
 const source=[
  "Security & Release Gates",
  "Release readiness must be confirmed.",
  "Owner review: add an owner.",
  "Owner: __________________",
  "Reviewed by: __________________",
  "Date: __________________"
 ].join("\n");
 assert.equal(E.hasReleaseOperationsEvidence(source),false);
 assert.equal(E.hasExplicitOwnershipEvidence(source),false);
});

test("NovaPay requirements receive task-specific verification hints",()=>{
 const cases=[
  ["Confirm user roles and account registration requirements",/every user role|registration rules/i],
  ["Define wallet balance and transaction terminology",/glossary|wallet-balance/i],
  ["Document acceptance criteria and non-goals",/in-scope requirement|exclusions/i],
  ["Design onboarding and identity verification screens",/onboarding|identity-verification screen/i],
  ["Provide validation and accessible error states",/assistive technology|correction path/i],
  ["Confirm navigation for signed-in and signed-out users",/navigation paths|protected screens/i],
  ["Define account and wallet API resources",/API resource|request and response schema/i],
  ["Document authentication, authorization, and error responses",/expired sessions|error responses/i],
  ["Add idempotency rules for transaction requests",/idempotency key|one transaction side effect/i],
  ["Display account balance and transaction history",/authoritative wallet|transaction record/i],
  ["Submit a payment request with confirmation",/successful confirmation|duplicate payment/i],
  ["Handle failed, pending, and duplicate transactions",/failed, pending and duplicate|second debit/i]
 ];
 for(const [requirement,expected] of cases){
  const draft=E.buildAcceptanceDraft(requirement);
  assert.match(draft.verification,expected,requirement);
 }
 const documentation=E.buildAcceptanceDraft("Document acceptance criteria and non-goals");
 assert.doesNotMatch(documentation.verification,/unsupported|corrupt files/i);
});


test("a generated quality-review appendix cannot certify its own missing release operations plan",()=>{
 const exported=[
  "NovaPay Mobile Wallet — Agent Spec & Client Pack",
  "Generated by StitchLab AI | iOS + Android Dual | Claude Code",
  "# CLAUDE.md — NovaPay Mobile Wallet",
  "## Project Context",
  "- Platform: iOS + Android Dual",
  "## Security & Release Gates",
  "- Enforce iOS Keychain + Android Keystore parity and zero hardcoded API keys.",
  "## Milestone 1: Discovery and requirements — NovaPay Mobile Wallet",
  "### Scope",
  "1. Confirm user roles and account registration requirements.",
  "2. Define wallet balance and transaction terminology.",
  "3. Document acceptance criteria and non-goals.",
  "CLIENT HANDOFF & SIGN-OFF PACK",
  "CLIENT MILESTONE BRIEF — NovaPay Mobile Wallet",
  "Review status: Pending client review",
  "Date: ______________________________",
  "This handoff is a project review draft. Acceptance, scope and release readiness must be confirmed by stakeholders.",
  "WORKPLAN QUALITY REVIEW",
  "# Workplan Quality Review — NovaPay Mobile Wallet",
  "- [ ] Release and operations plan — Define environments, release gates, rollback, monitoring and store submission where relevant.",
  "- [ ] Owners, priority or dates — Add a responsible owner, priority or target date to high-risk milestones.",
  "FINAL PROJECT ACCEPTANCE"
 ].join("\n");
 const evidence=E.reviewEvidenceText(exported);
 assert.ok(!evidence.includes("WORKPLAN QUALITY REVIEW"));
 assert.ok(!evidence.includes("rollback, monitoring and store submission"));
 assert.equal(E.hasReleaseOperationsEvidence(evidence),false);
 const checks=E.reviewCoverage(evidence,1,3);
 assert.equal(checks.find(c=>c.key==="release").ok,false);
 assert.equal(checks.find(c=>c.key==="ownership").ok,false);
});

test("real release evidence before the generated handoff appendix remains countable",()=>{
 const exported=[
  "NovaPay Mobile Wallet — Agent Spec & Client Pack",
  "Generated by StitchLab AI",
  "# Project Context",
  "Deploy to staging before the production rollout.",
  "Document rollback to the last approved build.",
  "Monitor crash reports and API error rates.",
  "Submit the approved binaries to TestFlight and Play Console.",
  "CLIENT HANDOFF & SIGN-OFF PACK",
  "WORKPLAN QUALITY REVIEW",
  "- [ ] Release and operations plan — Define environments, rollback, monitoring and store submission."
 ].join("\n");
 const evidence=E.reviewEvidenceText(exported);
 assert.match(evidence,/Deploy to staging/);
 assert.equal(E.hasReleaseOperationsEvidence(evidence),true);
});

test("ordinary external workplans are not truncated by Studio appendix filtering",()=>{
 const source=[
  "NovaPay project plan",
  "Release and operations",
  "Deployment: staging and production.",
  "Rollback: restore last approved release.",
  "Monitoring: track error rates."
 ].join("\n");
 assert.equal(E.reviewEvidenceText(source),source);
 assert.equal(E.hasReleaseOperationsEvidence(E.reviewEvidenceText(source)),true);
});
