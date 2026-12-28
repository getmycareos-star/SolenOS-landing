# SolenOS 12-Phase Caregiver Validation & Engineering Execution Ledger

**Purpose:** Persistent, version-controlled control document for the 12-phase SolenOS caregiver usability, care-information integrity, accessibility, QA, human validation, and release programme.

**Canonical location:** `getmycareos-star/SolenOS-landing/docs/SOLENOS_12_PHASE_EXECUTION_LEDGER.md`  
**Execution branch:** `main` only.  
**Companion codebase:** `getmycareos-star/SolenOS_backend`.  
**Last ledger update:** 2026-12-28 (Phase 1 inventory update)  
**Current overall state:** IN PROGRESS — Phase 1 baseline audit is not through its exit gate.

---

## Operating rules (mandatory)

1. Work directly on the existing `main` branch. Do not create branches or pull requests.
2. Do not deploy unless David explicitly authorizes deployment.
3. Do not use SQLite. PostgreSQL is the required persistence and integration-test database.
4. Do not introduce fake persistence, mock success paths presented as real functionality, or placeholder implementations.
5. Backend API authority remains FastAPI. Preserve server-side authentication, authorization, and person/family data isolation. Never trust browser-supplied identity or person IDs as authorization.
6. The Living Care Record (LCR) is the authoritative source of accepted care facts. Companion-generated interpretations must never silently become accepted facts.
7. Preserve source attribution, reporter/recorder/subject distinctions, event time versus recorded time, uncertainty, contradictions, corrections, and correction lineage.
8. Do not introduce diagnoses, causal conclusions, medication changes, or unsupported clinical claims. An empty record must not be represented as proof that no concern exists.
9. Community remains disabled/fail-closed. Qwen is not an authority for accepted LCR facts.
10. Preserve existing working functionality. Prefer small, reviewable, reversible changes. Do not weaken security or data-integrity controls to make tests pass.
11. No production database writes during verification. Use isolated test PostgreSQL databases and explicit cleanup.
12. A test is passed only when it was actually executed and its result is captured. Source inspection is not runtime verification.
13. TalkBack, VoiceOver, NVDA, real caregiver participation, consent, and other human/device-dependent checks must remain **NOT EXECUTED / HUMAN VALIDATION REQUIRED** until actually performed. Automated accessibility scans do not certify WCAG conformance.
14. Never report a phase as verified merely because one file, route, or test was inspected. Complete every exit-gate item or document a justified exception approved by the product owner.
15. Keep this ledger updated after every meaningful work session. Record exact commit SHAs, file paths, commands, raw outcomes, defects, blockers, and the next action. Do not replace evidence with a narrative claim.

## Status vocabulary

Use only these phase statuses:

- **NOT STARTED**
- **IN PROGRESS**
- **BLOCKED**
- **IMPLEMENTED — TESTS NOT COMPLETE**
- **VERIFIED — EVIDENCE AVAILABLE**
- **HUMAN VALIDATION REQUIRED**

A phase may have engineering work verified while its human validation remains outstanding. State both separately. Do not use “complete” to conceal outstanding gates.

## Current verified starting record (2026-12-28)

This is a carry-forward snapshot from repository inspection in the preceding work session. Re-check current `main` before relying on any SHA as current HEAD.

| Item | Last observed evidence / state | Limitation |
|---|---|---|
| Frontend repository | `getmycareos-star/SolenOS-landing`; current observed main HEAD `de204f7c6459a1aa041cc43d778d15e9849faca4` | Default branch main; local checkout/working tree unavailable |
| Backend repository | `getmycareos-star/SolenOS_backend`; current observed main HEAD `58995d8468c4635f4d2158ffe84a58c7b07562e7` | Default branch main; local checkout/working tree unavailable |
| Frontend source inspection | Today/workspace, Daily Care, Care Record, Documents, Companion, Handoffs, Open Loops, Appointments, Settings, AppShell, Reminders, display preferences, existing verification scripts | Source review only; not a full route/runtime audit |
| Backend source inspection | FastAPI entry point, persistence inventory, Alembic config, PostgreSQL CI script, security boundary docs | Source review only; no local test execution or live DB verification |
| Accessibility source finding | Display preference component exposed 100% and 125%; stored 150%/200% values were normalized down to 125% | Concrete source-level gap against 200% resize requirement; runtime not tested |
| CI snapshot | Some frontend runs queued; Vercel checks showed build-rate-limit failures; backend PostgreSQL migration validation had no final result at inspection time | Re-check current CI; a Vercel rate-limit failure is not evidence that application tests failed |
| Local checkout / working tree | Not inspected in that session | Clean/dirty state unknown |
| Browser/device execution | Not executed | Browser E2E, responsive runtime, TalkBack, VoiceOver, NVDA all unverified |
| Database integration | Not executed in an isolated PostgreSQL environment | Production schema/persistence/restart/device checks remain open |
| Human caregiver validation | Not conducted | No participant outcomes may be claimed |
| Repository inventory | Frontend: 42 routes, 19 workspace routes, 9 E2E files, 16 workflows, 296 verification files; backend: 42 API modules, 46 model modules, 119 services, 242 migrations, 300 test files, 18 workflows | Source/tree inventory only; runtime route export and tests pending |

**Concrete finding and implementation increment (not a phase exit):** the display preference component previously normalized stored 150% and 200% values down to 125% and exposed only 100%/125%. On 2026-12-28, this was changed on main to preserve 100%/125%/150%/200%, expose all four choices, and add static regression assertions in `scripts/verify-display-preferences.mts`. Commits: `e2ca48067b41ddc6dee97fc44f052560ad0af9b4` (component) and `6631affbbfc72442c17fc458117ce78f36c9f459` (regression assertions). **Not yet executed:** `npm run verify:display-preferences`, full frontend suite, actual 200% reflow at 320 CSS px, browser persistence/reload, and assistive-technology checks. Do not call this accessibility verified.

---

# Phase 1 — Actual application baseline audit

**Status: IN PROGRESS**  
**Exit gate: NOT MET**

### Checklist
- [x] Re-fetch both repositories' current `main` refs and exact HEAD SHAs.
- [x] Confirm repository default branch is `main` for both repositories; all inspection and commits in this programme target `main` only.
- [ ] Establish local checkout availability and record working-tree status before editing.
- [ ] Inventory frontend routes, layouts, navigation, shared components, state/data flows, API clients, feature flags, and hidden/disabled surfaces.
- [ ] Inventory backend routers, services, models, schemas, dependencies, authn/authz, background jobs, migrations, and persistence boundaries.
- [ ] Map each product surface to its frontend route, backend endpoint/service, database entities, and relevant tests.
- [ ] Inspect PostgreSQL schema/migrations and identify tables, constraints, indexes, ownership keys, retention, and migration drift risks.
- [ ] Inventory every existing test suite and CI workflow; distinguish configured, queued, passed, failed, skipped, and not executed.
- [ ] Inspect all major caregiver workflows from entry to persistence and retrieval, not only page rendering.
- [ ] Inspect identity isolation and authorization on every person/family-scoped read and write.
- [ ] Inspect responsive behavior targets: desktop, laptop, tablet, and narrow mobile.
- [ ] Inspect accessibility semantics, keyboard behavior, focus, form errors, announcements, text scaling, contrast, and reduced motion.
- [ ] Run baseline frontend/backend tests and static checks where the environment permits.
- [ ] Run backend integration tests against isolated PostgreSQL; prove test DB target and cleanup. Never use production.
- [ ] Record every finding with unique defect ID, file/route, evidence, severity, and whether it is reproduced or source-inspection-only.

### Exit gate
- [ ] Current main SHAs and working-tree state recorded.
- [ ] Complete route-to-API-to-database-to-test inventory recorded.
- [ ] Baseline test commands and actual outputs recorded, or exact environment blocker recorded.
- [ ] Authentication/authorization and person/family isolation reviewed across all scoped endpoints.
- [ ] Responsive/accessibility baseline documented with unexecuted checks explicitly marked.
- [ ] No critical unknown is silently treated as passed.

### Evidence record
- Findings: P1-001 through P1-009 recorded in `docs/SOLENOS_PHASE1_BASELINE_AUDIT.md`; source-level workflow spot checks added for Daily Care, LCR context, Documents, Companion review, Appointments, Handoffs and Open Loops.
- Files/routes inspected: frontend `package.json`, API client, workspace layout/shell, route tree; backend app entry point, v1 API, database/config, 10 API modules, route/security inventory scripts, migration graph tests, identity/auth tests, PostgreSQL RLS test and CI workflows.
- Commands actually executed: repository metadata/tree fetches; GitHub source reads/search; local `pwd`, directory listing and `git status --short --branch` (not a repository).
- Test outcomes: no tests executed; frontend/backend workflows observed queued. See audit report for run IDs.
- Defect IDs: P1-001 to P1-009 (all open; source-inspection findings unless otherwise stated).
- Blockers: no executable checkout; no isolated PostgreSQL test service; SQLite usage conflicts with PostgreSQL-only constraint.
- Commit SHA: `5ba98d4b8b589248b57f7109fce307928ce6dce5` (Phase 1 report and critical workflow spot-check addendum).
- Next action: establish an authorized executable checkout and isolated PostgreSQL test environment; then run baseline suites.

---

# Phase 2 — Caregiver testing architecture

**Status: NOT STARTED**

### Checklist
- [ ] Define a repeatable test protocol and facilitator instructions.
- [ ] For each task specify initial app state, participant role, test data, exact user instruction, expected result, objective completion criteria, and integrity criteria.
- [ ] Specify failure criteria and recovery criteria for each task.
- [ ] Include accessibility-specific task variants and assistive-technology setup.
- [ ] Define neutral facilitation rules; avoid leading participants or teaching the interface during scored attempts.
- [ ] Define how assistance is recorded and how assisted completion differs from independent completion.
- [ ] Define objective measurements: independent completion, assistance count, task time, errors, misunderstandings, information misrepresentation, lost input, and recovery success.
- [ ] Define post-task comprehension and confidence questions without treating confidence as proof of correctness.
- [ ] Define privacy-safe session recording, note-taking, data minimization, retention, and deletion procedures.
- [ ] Pilot the protocol internally with fictional data only; do not present internal staff tests as caregiver validation.

### Exit gate
- [ ] Every task has an unambiguous setup, instruction, expected outcome, and scoring rubric.
- [ ] Facilitator script minimizes bias.
- [ ] Data collection and consent/privacy process is documented.
- [ ] Accessibility and failure-recovery tasks are included.

### Evidence record
- Protocol location/version:
- Internal dry-run evidence:
- Defects:
- Blockers:
- Commit SHA:
- Next action:

---

# Phase 3 — Realistic fictional care scenario library

**Status: NOT STARTED**

Create at least 12 coherent, fictional, internally consistent scenarios. They must exercise timelines, attribution, uncertainty, evidence, persistence, correction, retrieval, and handoff behavior.

### Required scenarios
- [ ] S03-01 Behavioural observation.
- [ ] S03-02 Fall or near-fall.
- [ ] S03-03 Conflicting caregiver reports.
- [ ] S03-04 Incorrect Companion interpretation requiring caregiver correction.
- [ ] S03-05 Hospital discharge document and evidence review.
- [ ] S03-06 Recurring behavioural changes over time.
- [ ] S03-07 Unresolved concern / Open Loop.
- [ ] S03-08 Missed appointment and follow-up.
- [ ] S03-09 Multiple caregivers with distinct permissions and reports.
- [ ] S03-10 Missing historical information / incomplete record.
- [ ] S03-11 Failed submission, retry, and recovery.
- [ ] S03-12 Caregiver returns after several days and needs continuity.

### For every scenario
- [ ] Define fictional person, caregivers, roles, and permissions.
- [ ] Define event timestamps, recorded timestamps, time zones where relevant, and sequence.
- [ ] Define reporter, recorder, subject, source/evidence, and verification state.
- [ ] Define uncertainty and any contradictions without inventing resolution.
- [ ] Define expected LCR facts, excluded/unaccepted interpretations, and correction lineage.
- [ ] Define what Today, historical retrieval, Open Loops, Documents, and Handoffs should show.
- [ ] Define expected behavior when data is absent, delayed, duplicated, conflicting, or unavailable.
- [ ] Ensure all names and data are fictional and do not resemble real participant records.

### Exit gate
- [ ] At least 12 scenarios are documented and internally coherent.
- [ ] Each scenario has deterministic expected outcomes and integrity assertions.
- [ ] Scenarios cover all required failure modes and cross-surface retrieval.

### Evidence record
- Scenario library location/version:
- Scenario count:
- Coverage gaps:
- Commit SHA:
- Next action:

---

# Phase 4 — Caregiver interface implementation

**Status: NOT STARTED**

Implement and verify caregiver-facing behavior across all product surfaces. Do not treat visual polish as a substitute for workflow correctness.

### Surface checklist
- [ ] Today / workspace overview.
- [ ] Daily Care capture and history.
- [ ] Living Care Record / Care Record.
- [ ] Documents and evidence review.
- [ ] AI Companion and safe fact-capture/correction flow.
- [ ] Appointments and outcome review.
- [ ] Handoffs.
- [ ] Open Loops.
- [ ] Reminders.
- [ ] Settings, account, privacy, accessibility preferences, and recovery paths.
- [ ] Navigation, global shell, responsive layouts, and cross-surface deep links.

### For each surface
- [ ] Verify loading, success, empty, error, offline/unavailable, and retry states.
- [ ] Verify save/submit confirmation reflects actual server persistence, not optimistic fiction.
- [ ] Verify validation is understandable and actionable.
- [ ] Verify unsaved input is preserved or the loss is explicitly prevented/communicated.
- [ ] Verify back navigation and route transitions do not silently discard work.
- [ ] Verify keyboard and touch interaction.
- [ ] Verify desktop, laptop, tablet, and mobile layout behavior.
- [ ] Verify labels and language are caregiver-friendly and avoid internal technical/clinical jargon.
- [ ] Verify disabled Community remains inaccessible and fail-closed.
- [ ] Verify Companion suggestions remain distinct from accepted LCR facts.

### Exit gate
- [ ] Every listed surface has end-to-end workflow evidence, including error and recovery states.
- [ ] No critical path is represented by a nonfunctional placeholder.
- [ ] Navigation and persistence behavior are verified, not inferred from component presence.

### Evidence record
- Surfaces implemented:
- Files changed:
- Backend/API changes:
- Database changes:
- Commands and tests:
- Remaining defects:
- Commit SHA:
- Next action:

---

# Phase 5 — Care-information integrity

**Status: NOT STARTED**

### Checklist
- [ ] Source attribution is preserved for every accepted care fact.
- [ ] Reporter, recorder, and subject are distinct where applicable.
- [ ] Event time, recorded time, and correction time are represented distinctly.
- [ ] Uncertainty is retained and visible in caregiver-appropriate language.
- [ ] Conflicting reports coexist without silent overwrite or fabricated resolution.
- [ ] Corrections preserve prior values, correction author, reason/context where supplied, and lineage.
- [ ] Companion interpretations cannot silently become accepted LCR facts.
- [ ] Caregiver confirmation/acceptance is explicit and auditable where required.
- [ ] Historical retrieval can find older relevant facts beyond a small recent-message window.
- [ ] Retrieval results preserve source, date, uncertainty, and context.
- [ ] Empty/incomplete history is not framed as proof that an event or concern did not occur.
- [ ] Document evidence is linked to extracted/accepted facts with traceable provenance.
- [ ] Persistence survives process restart and separate-session/device retrieval.
- [ ] Server-side authorization protects all person/family-scoped operations.
- [ ] Cross-person and cross-family isolation tests cover reads, writes, search, retrieval, documents, and handoffs.
- [ ] Failure/retry/idempotency behavior cannot create silent duplication or loss.
- [ ] Audit trail and retention behavior are tested against policy.

### Exit gate
- [ ] No unresolved critical misrepresentation, silent data loss, unauthorized access, or provenance break.
- [ ] Isolated PostgreSQL tests verify write/read/correction/restart/retrieval behavior.
- [ ] Cross-person isolation is proven by negative tests.
- [ ] Companion-to-LCR authority boundary is proven by tests.

### Evidence record
- Data model and migrations:
- Integrity tests:
- Isolation tests:
- Defect IDs:
- Commit SHA:
- Next action:

---

# Phase 6 — Accessibility implementation (WCAG 2.2 AA target)

**Status: NOT STARTED**  
**Manual assistive technology status at last review: NOT EXECUTED**

### Checklist
- [ ] Audit semantic HTML landmarks, headings, lists, tables, and reading order.
- [ ] Ensure every control has an accessible name, role, state, and value.
- [ ] Verify complete keyboard operation and logical focus order.
- [ ] Verify visible focus indicators and no keyboard traps.
- [ ] Verify dialogs, menus, popovers, and route changes manage and restore focus correctly.
- [ ] Verify forms expose labels, instructions, required state, inline errors, and error summaries to assistive technology.
- [ ] Verify dynamic updates and save/error states are announced without excessive interruption.
- [ ] Verify touch target sizing and spacing against WCAG 2.2 AA requirements.
- [ ] Verify text and non-text contrast.
- [ ] Verify information is not communicated by color alone.
- [ ] Verify text resizing to 200% without loss of content or functionality.
- [ ] Verify reflow at 320 CSS pixels without two-dimensional scrolling except where inherently required.
- [ ] Verify zoom, orientation, reduced motion, and user display preferences.
- [ ] Verify accessible names match visible labels and voice-control expectations.
- [ ] Run automated axe or equivalent scans across all relevant routes and states.
- [ ] Manually test TalkBack on Android across core workflows.
- [ ] Manually test VoiceOver on iPhone/iPad across core workflows.
- [ ] Manually test NVDA on Windows across core workflows.
- [ ] Record device, OS, browser, assistive-technology version, route, steps, outcome, and defects for each manual test.
- [ ] Fix defects and rerun the same tests; retain before/after evidence.

### Known carry-forward item
- [ ] Reinspect global display preference normalization and implementation. Prior source inspection found only 100% and 125% options and normalization of 150%/200% values down to 125%. Verify current source before changing it; add persistence, 200% resize, and 320 CSS px reflow regression tests.

### Exit gate
- [ ] Automated scans run on all relevant routes/states with findings triaged.
- [ ] Keyboard-only workflow tests pass.
- [ ] 200% resize and 320 CSS px reflow are demonstrated.
- [ ] TalkBack, VoiceOver, and NVDA manual tests are executed and evidenced, or explicitly remain HUMAN VALIDATION REQUIRED.
- [ ] Do not claim WCAG 2.2 AA conformance based solely on automated scans or an older accessibility summary.

### Evidence record
- Automated tool/version and results:
- Keyboard test evidence:
- 200% resize/reflow evidence:
- TalkBack report:
- VoiceOver report:
- NVDA report:
- Outstanding defects:
- Commit SHA:
- Next action:

---

# Phase 7 — Internal end-to-end QA

**Status: NOT STARTED**

### Checklist
- [ ] Unit tests cover critical frontend logic and backend services.
- [ ] Backend integration tests run against isolated PostgreSQL.
- [ ] Migration tests run from a clean database and supported upgrade path.
- [ ] Browser E2E tests cover every core caregiver workflow.
- [ ] Authn/authz and cross-person/family isolation tests run.
- [ ] Care-information provenance, uncertainty, correction, conflict, and historical retrieval tests run.
- [ ] Document upload/review and evidence-linkage tests run.
- [ ] Handoff and Open Loop lifecycle tests run.
- [ ] Failure injection covers network interruption, timeout, validation rejection, server error, duplicate submission, and retry.
- [ ] Recovery tests verify no silent input loss or false success.
- [ ] Responsive tests cover desktop/laptop/tablet/mobile viewports.
- [ ] Accessibility automated and keyboard tests run.
- [ ] Test data is fictional and cleanup is verified.
- [ ] Record flaky tests separately; do not hide or repeatedly rerun failures until green without root-cause analysis.
- [ ] Confirm no tests wrote to production data.

### Exit gate
- [ ] All critical suites have actual recorded outcomes.
- [ ] Critical failures are fixed or block progression.
- [ ] Isolated PostgreSQL target and cleanup are proven.
- [ ] Core workflows pass in browser automation with evidence.

### Evidence record
- Commands:
- Test reports:
- PostgreSQL target/cleanup proof:
- Browser/device matrix:
- Failed/flaky tests:
- Commit SHA:
- Next action:

---

# Phase 8 — Recruitment preparation for an initial cohort of five U.S. caregivers

**Status: NOT STARTED**  
**Human-dependent phase; preparation does not equal recruitment or participation.**

### Checklist
- [ ] Define inclusion criteria: U.S.-based family caregivers with relevant older-adult/dementia caregiving experience.
- [ ] Seek variation in digital confidence, device access, caregiving arrangement, and accessibility needs.
- [ ] Prepare truthful recruitment message describing MVP maturity and limitations.
- [ ] Prepare plain-language study information and informed-consent materials.
- [ ] State clearly that SolenOS is an early MVP, not a medical device or source of medical advice.
- [ ] Define participant privacy, recording, note-taking, retention, deletion, and access controls.
- [ ] Define compensation and payment logistics transparently; do not promise unapproved amounts.
- [ ] Define screening and scheduling process.
- [ ] Define facilitator roles and conflict-of-interest disclosure.
- [ ] Ensure fictional test scenarios are used unless a separately approved, minimized real-data protocol exists.
- [ ] Prepare accessible remote-session instructions and alternatives.
- [ ] Track recruitment status without inventing participants or implying commitment.

### Exit gate
- [ ] Recruitment and consent materials are ready and reviewed.
- [ ] Privacy and recording procedures are explicit.
- [ ] Five eligible participants are actually recruited and consented before Phase 9 sessions begin.

### Evidence record
- Recruitment channels:
- Materials:
- Consent/privacy review:
- Participant count/status (no unnecessary identifying data):
- Blockers:
- Next action:

---

# Phase 9 — Actual caregiver validation

**Status: HUMAN VALIDATION REQUIRED**  
**No participant sessions or outcomes may be fabricated.**

### Core tasks
- [ ] Find the most important current care issue.
- [ ] Record a new care observation.
- [ ] Correct an incorrect AI interpretation.
- [ ] Find an earlier event.
- [ ] Understand a contradiction between reports.
- [ ] Prepare a handoff for another caregiver.
- [ ] Recover from a failed save/submission.

### Additional probes
- [ ] Explain what Today is communicating.
- [ ] Find the source and reporter of a care fact.
- [ ] Identify what remains unresolved.
- [ ] Review a document and understand what is and is not confirmed.
- [ ] Return after several days and recover continuity.
- [ ] Navigate core tasks with the participant's usual assistive technology when applicable.

### Measurements
- [ ] Independent task completion.
- [ ] Time on task.
- [ ] Number and type of errors.
- [ ] Assistance/intervention count.
- [ ] Correct comprehension of care information and uncertainty.
- [ ] Ability to identify source/reporter and chronology.
- [ ] Trust calibration (including appropriate skepticism).
- [ ] Cognitive friction and navigation difficulty.
- [ ] Accessibility barriers.
- [ ] Misrepresentation, missing information, or false-success events.

### Exit gate
- [ ] Five actual eligible U.S. caregivers complete documented sessions, or actual recruitment constraints are reported without pretending the target was met.
- [ ] Findings are tied to observed behavior and session evidence.
- [ ] Formative sample limitations are stated; do not claim statistical representativeness.

### Evidence record
- Session IDs (pseudonymous):
- Actual participant count:
- Task outcomes:
- Observed failures:
- Accessibility findings:
- Consent/recording compliance:
- Next action:

---

# Phase 10 — Failure analysis and prioritization

**Status: NOT STARTED**

### Checklist
- [ ] Assign every defect a unique stable ID.
- [ ] Record workflow, scenario, participant/session ID where applicable, and environment.
- [ ] Record exact reproduction steps.
- [ ] Record expected and actual behavior.
- [ ] Attach objective evidence (logs, screenshots, test output, recording reference where consented).
- [ ] Assign severity and explain user/data/safety impact.
- [ ] Separate confirmed root cause from hypothesis.
- [ ] Identify affected routes, APIs, data entities, roles, and other scenarios.
- [ ] Define correction and regression-test requirements.
- [ ] Define verification owner/action and status.
- [ ] Prioritize in this order: critical care-information misrepresentation; authorization/isolation; silent input/data loss; correction/conflict/provenance; accessibility blockers; core workflow failure; historical retrieval/handoff failure; status/error/recovery defects; navigation; visual polish.

### Exit gate
- [ ] Every observed defect is logged and prioritized.
- [ ] Critical defects have root-cause investigations and explicit release-blocking status.
- [ ] No severity is reduced solely to improve a score.

### Evidence record
- Defect register:
- Critical blockers:
- Root-cause evidence:
- Prioritized correction queue:
- Next action:

---

# Phase 11 — Implement corrections and repeat validation

**Status: NOT STARTED**

### Checklist for each defect
- [ ] Reproduce the defect on current main.
- [ ] Identify and document root cause.
- [ ] Implement the smallest safe correction.
- [ ] Add a regression test that fails before the fix and passes after it.
- [ ] Run relevant unit, integration, PostgreSQL, auth/isolation, accessibility, and browser tests.
- [ ] Verify adjacent workflows and scenario coverage.
- [ ] Review diff for regressions, security weakening, fake persistence, and scope drift.
- [ ] Record exact commit SHA and actual test output.
- [ ] Re-run affected caregiver task(s) where human behavior or comprehension may change.
- [ ] Recruit/consent a fresh cohort of five for repeat validation after major corrections; do not reuse old results as proof of new behavior.
- [ ] Preserve unresolved defects and explicitly state residual risk.

### Exit gate
- [ ] Critical defects are corrected and independently reverified.
- [ ] Regression evidence exists for each fix.
- [ ] Major usability changes receive fresh human validation.
- [ ] No fix is marked verified based only on code inspection.

### Evidence record
- Defects corrected:
- Files/DB migrations changed:
- Regression tests:
- Human retest evidence:
- Residual defects:
- Commit SHA:
- Next action:

---

# Phase 12 — Release validation and evidence report

**Status: NOT STARTED**

### Usability gate
- [ ] Target: at least 90% independent completion across defined core tasks, with per-task results shown.
- [ ] Target: at least 80% first-time comprehension of Today, measured against a predefined rubric.
- [ ] Report task-level outcomes, sample size, assistance, time, errors, and confidence/comprehension separately.
- [ ] Do not allow averages to conceal a critical workflow failure.

### Information-integrity gate
- [ ] Zero unresolved critical care-information misrepresentation.
- [ ] No silent loss of caregiver input.
- [ ] Source attribution and reporter/recorder/subject distinctions preserved.
- [ ] Event/recorded/correction chronology preserved.
- [ ] Contradictions and uncertainty handled honestly.
- [ ] Corrections preserve lineage.
- [ ] Historical retrieval and handoffs preserve context and provenance.
- [ ] Companion does not silently promote interpretations to accepted facts.

### Accessibility gate
- [ ] WCAG 2.2 AA target reviewed against applicable criteria with documented evidence.
- [ ] Keyboard-only operation verified.
- [ ] 200% text resize and 320 CSS px reflow verified.
- [ ] TalkBack, VoiceOver, and NVDA results recorded individually.
- [ ] Any unexecuted assistive-technology check remains an explicit release blocker or documented limitation; never mark it passed.

### Security, persistence, and operations gate
- [ ] Authentication and authorization verified server-side.
- [ ] Cross-person/family isolation verified.
- [ ] PostgreSQL migrations and persistence verified.
- [ ] Restart/session/device continuity verified where supported.
- [ ] Error/retry/recovery and audit behavior verified.
- [ ] Production readiness is not inferred from MVP tests.
- [ ] Deployment remains prohibited until separately authorized.

### Final report
- [ ] Scope and exact commits.
- [ ] Test matrix and actual outcomes.
- [ ] Caregiver cohort, methodology, and limitations.
- [ ] Defect register and unresolved risks.
- [ ] Accessibility evidence and unexecuted checks.
- [ ] Integrity/security evidence.
- [ ] Release decision with explicit blockers and rationale.

### Exit gate
- [ ] Every gate is supported by evidence.
- [ ] Critical integrity, authorization, silent-loss, and accessibility blockers cannot be averaged away.
- [ ] Final decision is explicit: release candidate accepted, blocked, or further validation required.

### Evidence record
- Final report location:
- Frontend SHA:
- Backend SHA:
- Test evidence:
- Human validation evidence:
- Accessibility evidence:
- Open blockers:
- Release decision:
- Decision date:

---

## Session handoff — update every time work pauses

**Current phase:** Phase 1 — IN PROGRESS  
**Current subtask:** Establish executable checkout and isolated PostgreSQL test environment; complete route/API/database/test trace and execute baseline suites.  
**Last observed frontend main SHA:** `5ba98d4b8b589248b57f7109fce307928ce6dce5`.  
**Last observed backend main SHA:** `58995d8468c4635f4d2158ffe84a58c7b07562e7`.  
**Changes in this programme:** Phase 1 inventory report, critical workflow handler spot-check addendum and ledger evidence updates committed directly to frontend main. No backend or database changes.  
**Frontend baseline test/typecheck/build:** NOT EXECUTED; no local checkout/runtime. Latest frontend validation run `52385102713` queued.  
**Backend baseline/PostgreSQL migration runs:** NOT EXECUTED; latest runs `52358257409`, `52358257482`, `52358257379`, `52358257313`, `52358257385` queued.  
**SQLite policy conflict:** OPEN — backend config defaults to SQLite locally and multiple test modules instantiate SQLite.  
**Manual TalkBack / VoiceOver / NVDA:** NOT EXECUTED.  
**Actual caregiver sessions:** NOT CONDUCTED.  
**Production DB writes:** None authorized; none performed.  
**Phase 1 audit report:** `docs/SOLENOS_PHASE1_BASELINE_AUDIT.md` (includes current handler spot-check addendum).  
**Deployment:** Not authorized; do not deploy.

At each pause, replace this handoff with:
- exact current phase and checklist item;
- exact frontend/backend main SHAs;
- exact files changed and relevant diff summary;
- migrations/database effects;
- commands actually run and complete outcomes;
- tests not run and why;
- defect IDs opened/closed;
- evidence locations;
- blockers;
- one precise next action.

**Resume rule:** Re-read this ledger and re-check current repository state before doing work. Continue from the earliest unchecked item in the active phase. Do not skip ahead to visually attractive or easy tasks while earlier exit-gate work remains open.
