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
 ].join("\\n");
 const rows=E.parseWorkplan(source);
 assert.equal(rows.length,6);
 assert.equal(rows[0].title,"Milestone 1: Discovery and requirements");
 assert.equal(rows[5].title,"Milestone 6: Release and handoff");
});
