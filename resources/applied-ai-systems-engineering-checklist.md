# A Practical Engineering Checklist for Shipping AI-Enabled Products

Building an AI feature is not the same as shipping a reliable AI-enabled product. A prototype can produce a convincing answer while still failing on incomplete inputs, ambiguous requirements, permissions, retrieval errors, provider outages, or unsafe tool calls.

This checklist is designed for developers and small engineering teams taking an AI-enabled application from idea to a release that can be tested, operated, and handed over. It is intentionally tool-agnostic: use it with Python, FastAPI, TypeScript, PostgreSQL, hosted models, local models, retrieval systems, or agent frameworks.

## 1. Specify the problem before selecting the model

- [ ] Name the user and the job the system is meant to complete.
- [ ] Describe the current workflow and the specific failure or cost the product should reduce.
- [ ] Define success in observable terms. Avoid goals such as "make the AI smarter".
- [ ] Separate must-have behaviour from optional enhancements.
- [ ] Record non-goals so the system does not silently expand in scope.
- [ ] Identify decisions that must remain with a human.
- [ ] Write acceptance criteria for normal, boundary, and failure cases.

A useful requirement describes a trigger, the expected behaviour, and a way to verify the result. For example: "When a user asks about a policy that is absent from the approved knowledge base, the assistant must say that the source material does not contain an answer rather than inventing one."

## 2. Define the system boundary and data contracts

- [ ] Draw the request path from user interface to API, model, tools, data stores, and external services.
- [ ] Define typed request and response schemas at every service boundary.
- [ ] Validate inputs before they reach model prompts or privileged tools.
- [ ] Give every record a stable identifier and an explicit owner or tenant boundary where applicable.
- [ ] Decide how versioning, retries, timeouts, and idempotency work.
- [ ] Make error responses predictable and safe to display.
- [ ] Keep secrets server-side; never place privileged credentials in browser code or generated project files.

For retrieval applications, define the source record, document version, chunk or passage identifier, and metadata needed to trace an answer back to the material that supports it.

## 3. Treat retrieval and tool use as controlled interfaces

- [ ] Restrict retrieval to approved sources and the current user's authorised scope.
- [ ] Preserve source metadata through parsing, chunking, indexing, and answer generation.
- [ ] Display citations or evidence that a person can inspect.
- [ ] Handle conflicting, stale, incomplete, and unavailable sources explicitly.
- [ ] Make "not found" a valid outcome.
- [ ] Give tools narrow permissions and validate every tool argument.
- [ ] Require human approval for high-impact or irreversible actions.
- [ ] Treat retrieved documents and tool outputs as untrusted data, not instructions.

A confident answer is not proof of correctness. The product should make it possible to inspect the evidence and understand when the system could not support a response.

## 4. Build an evaluation set before launch

- [ ] Collect representative questions, tasks, and inputs from the intended workflow.
- [ ] Include normal cases, edge cases, ambiguous requests, and missing-data cases.
- [ ] Add adversarial or malformed inputs relevant to the product's threat model.
- [ ] Record expected behaviour and the evidence needed to pass each case.
- [ ] Measure task completion, factual support, citation quality, refusal behaviour, latency, and cost where relevant.
- [ ] Run the same evaluation after prompt, model, retrieval, or code changes.
- [ ] Keep a failure register and assign an owner to important defects.

Do not rely on a handful of polished demonstrations. A small, repeatable set of realistic tests is more useful than an unrepeatable demo that only shows successful outputs.

## 5. Review security, privacy, and operational risks

- [ ] Map what data is collected, processed, stored, logged, and sent to third parties.
- [ ] Minimise sensitive data in prompts, logs, analytics, and error reports.
- [ ] Enforce authentication, authorisation, tenant isolation, and least privilege at the API.
- [ ] Test prompt-injection paths through user input, retrieved documents, and tool results.
- [ ] Protect credentials and rotate them using a documented process.
- [ ] Set limits for uploads, tokens, tool calls, retries, and request rates.
- [ ] Define behaviour when a model, vector store, database, or external API is unavailable.
- [ ] Record security limitations and residual risks rather than implying that testing eliminates all risk.

Choose controls based on the product's real data, users, integrations, and consequences. A personal research assistant and an assistant that can change customer records do not have the same risk profile.

## 6. Make the release reproducible

- [ ] Provide setup instructions, configuration examples, and dependency versions.
- [ ] Keep development, test, and production configuration separate.
- [ ] Add automated tests for critical application logic and service contracts.
- [ ] Document database migrations and rollback expectations.
- [ ] Check logging, monitoring, alerting, and support ownership.
- [ ] Test the deployed build, not only the local development environment.
- [ ] Verify that a fresh environment can be configured from the documented steps.

## 7. Prepare a useful handover

- [ ] Describe the architecture and the important design decisions.
- [ ] List services, data stores, integrations, and their owners.
- [ ] Document user roles, permissions, and operational procedures.
- [ ] Include test and evaluation results with known limitations.
- [ ] Explain how to update data, prompts, models, and integrations safely.
- [ ] Provide a recovery and escalation path.
- [ ] Confirm who accepts the system and who supports it after release.

## Release gate

A practical release decision can be made with five questions:

1. **Specified:** Can the team explain what the product must and must not do?
2. **Verifiable:** Can a reviewer reproduce the expected behaviour with test cases?
3. **Traceable:** Can important outputs be connected to their source data or execution path?
4. **Controlled:** Are permissions, secrets, external actions, and failure modes bounded?
5. **Operable:** Can another engineer configure, test, deploy, and support the system from the handover material?

A "no" is not automatically a reason to cancel a release. It is a signal to document the gap, reduce the release scope, or complete the missing control before the affected capability is enabled.

---

**Related workflow:** For mobile-app projects where the initial requirements arrive as a PDF workplan, [Workplan Studio](https://stitchlabai.space/workplan-studio) turns the document into milestone-level engineering specifications, acceptance criteria, and handoff files for coding agents.

---

**Further learning:** StitchLab AI Academy runs a six-week, live-online Applied AI Systems Engineering programme covering specification, implementation, retrieval and integrations, evaluation, security, deployment, and a final technical defence. See the [programme and curriculum](https://stitchlabai.space/academy/). This checklist is free to use independently; the programme is an optional structured learning route.
