# SolenOS Phase 1 — Baseline audit evidence

**Audit date:** 2026-12-28  
**Scope:** Source and repository metadata inspection of frontend and backend current `main`; no runtime execution or deployment.  
**Canonical programme ledger:** `docs/SOLENOS_12_PHASE_EXECUTION_LEDGER.md`  
**Status:** Phase 1 remains **IN PROGRESS**. This report is an inventory increment, not an exit-gate assertion.

## 1. Repository identity and execution environment

| Item | Frontend | Backend |
|---|---|---|
| Repository | `getmycareos-star/SolenOS-landing` | `getmycareos-star/SolenOS_backend` |
| Default branch | `main` | `main` |
| Observed current HEAD | `de204f7c6459a1aa041cc43d778d15e9849faca4` | `58995d8468c4635f4d2158ffe84a58c7b07562e7` |
| HEAD commit time | 2026-12-28 21:03:31 UTC | 2026-12-28 18:28:29 UTC |
| Source tree files | 2,659 | 934 |

Both repositories' GitHub metadata reports `main` as the default branch. The frontend HEAD was read from `/commits/main`; the backend HEAD was read from `/commits/main`. Recursive Git trees were fetched at those exact SHAs and were not marked truncated.

**Local execution limitation:** the available execution container starts at `/`, contains no repository checkout, and `git status --short --branch` returns `fatal: not a git repository`. A previous clone attempt failed because the container could not resolve GitHub. Therefore no local working-tree cleanliness, install state, Node/Python environment, or local test result can be asserted. GitHub API source reads are not a substitute for a local checkout.

## 2. Repository inventory

### Frontend

- 42 Next.js App Router `page.*` routes.
- 19 workspace routes under `src/app/workspace`.
- 9 browser/E2E JavaScript or TypeScript files under `e2e/`.
- 2 acceptance/smoke spec files under `tests/`.
- 16 GitHub Actions workflow files.
- 296 files matching `scripts/verify-*`.
- 291 npm scripts in `package.json`.
- The `test` script is a serial chain of 73 named verification commands. It includes task-adaptive verification, display-preference verification, navigation/accessibility contracts, LCR, Companion, identity, documents, handoffs, Open Loops, appointments, and persistence-related checks.
- `typecheck` is `tsc --noEmit`; `build` is `next build`.
- There is **no `lint` script** in the inspected `package.json`. This is an inventory gap, not a claim that no lint tooling exists elsewhere.

Workspace route inventory:

```text
/workspace
/workspace/daily-care
/workspace/record
/workspace/care-continuity
/workspace/care-continuity/changes
/workspace/care-continuity/clarification
/workspace/timeline
/workspace/documents
/workspace/companion
/workspace/appointments
/workspace/handoffs
/workspace/open-loops
/workspace/reminders
/workspace/notifications
/workspace/community
/workspace/plugins
/workspace/more
/workspace/settings
/workspace/continuity
```

Other route families include public/product pages, account entry and invitation flows, help/privacy/terms, and operational routes under `/ops`. Those operational routes require a separate authorization and exposure review; route existence alone does not prove they are accessible to ordinary caregivers.

### Backend

- 42 Python modules under `backend/app/api/`.
- 46 Python model modules under `backend/app/models/`.
- 119 Python service modules under `backend/app/services/`.
- 242 Alembic revision files under `backend/alembic/versions/`.
- 300 Python files under `backend/tests/`.
- 18 GitHub Actions workflow files.
- A runtime route exporter exists at `backend/scripts/export_registered_routes.py`; its associated test requires more than 100 registered routes, unique method/path pairs, explicit consumer and persistence domain mappings, and no Community API route.
- A second route/dependency inventory exists at `backend/scripts/mounted_route_authorization_inventory.py`; its test explicitly requires every discovered route to remain marked `review_required=True`. This is correctly conservative: static helper detection is not authorization proof.
- `backend/scripts/security_enforcement_inventory.py` statically inventories route-level security signals and explicitly states it is a coverage detector, not a security certifier.

## 3. Product-surface to API and persistence map

This is a domain-level source map based on the existing route exporter mappings and frontend route families. It is not yet a verified per-callsite trace; the runtime route export and handler-level review remain required.

| Caregiver surface | Frontend route(s) | Backend API families | Persistence families identified by source map |
|---|---|---|---|
| Today / workspace | `/workspace` | workspace activity, care continuity, care delta, appointments, open loops, reminders, notifications | workspace activity, CareAssertion/EvidenceObservation projections, CareDeltaRun, appointment workspaces, OpenLoop and notification records |
| Daily Care | `/workspace/daily-care` | daily, events, evidence, capture review, situation, care windows, locations | CareEvent, Evidence, CaptureAnalysis, CareDeltaRun, CareAssertion and reconciliation records |
| Care Record / LCR | `/workspace/record`, `/workspace/care-continuity*`, `/workspace/timeline`, `/workspace/continuity` | care-continuity, insights, corrections, observations, uncertainty, change, care-delta, transitions | CareAssertion, EvidenceObservation, CareRecordRelationship, revisions, contradictions, OpenQuestion/InformationGap, Situation and source-linked change records |
| Documents | `/workspace/documents` | upload, documents/document, evidence, document extraction and lifecycle | Evidence, durable document objects, CaptureAnalysis, document proposals/reviews, accepted CareAssertion records |
| Companion | `/workspace/companion` | assistant, conversation, companion review, LCR orientation | ConversationSession/Message, background jobs, AIOutputLCRProposal/Decision, review and reconciliation records; acceptance remains a separate governed workflow |
| Appointments | `/workspace/appointments` | appointments, appointment-workspaces, calendar intelligence | Appointment and AppointmentWorkspaceRecord/Revision |
| Handoffs | `/workspace/handoffs` | handoff-drafts, handoffs, share-intake, caregiver access | Handoff drafts, delivery/intake/acknowledgment and responsibility-transfer provenance |
| Open Loops | `/workspace/open-loops` | open-loops, registered-actions, uncertainty | OpenLoop lifecycle, assignments/dependencies, action and decision/outcome records |
| Reminders / notifications | `/workspace/reminders`, `/workspace/notifications` | reminders, notifications, push notifications | Reminder assignments/lifecycle, delivery attempts and push subscription records |
| Settings / identity | `/workspace/settings`, account and invitation routes | sessions, accounts, identity, caregiver-access, privacy requests, caregiver preferences | AnonymousSession, CaregiverAccount, device/recovery/audit, access grants/consents, privacy requests/exports and caregiver preferences |
| Community | `/workspace/community` exists as a frontend route | Community API endpoints are expected not to be registered | Community remains disabled; backend test asserts representative Community endpoints return 404 |

## 4. Authentication, authorization, and data isolation — source review

Evidence inspected:

- `backend/app/main.py`: FastAPI app and router registration entry point.
- `backend/app/api/v1.py`: large legacy/versioned API module.
- `backend/tests/test_api_authentication_perimeter.py`: checks every mounted API route is inside the versioned bearer-session perimeter or an explicitly classified legacy boundary; includes a test that requests without bearer sessions are rejected.
- `backend/tests/test_identity_security.py`: exercises device registration/revocation and cross-recipient evidence access, but this particular test constructs an in-memory SQLite database.
- `backend/tests/test_mounted_route_authorization_inventory.py`: inventories mounted routes and deliberately leaves every route requiring human review.
- `backend/tests/test_registered_route_inventory.py`: validates route count, duplicate method/path absence, Community route absence, domain mapping and conservative authorization review fields.
- `backend/scripts/security_enforcement_inventory.py`: static helper/scope-marker scan.
- `backend/tests/test_rls_policy_runtime_postgres.py`: performs a real PostgreSQL RLS behavior test using a disposable synthetic table and a non-owner, non-BYPASSRLS role. Its own docstring says it does not certify every SolenOS tenant table.
- `backend/tests/test_postgres_security_posture.py`: tests posture-report behavior using a test double; this is not a live database posture result.

**Finding:** the repository has meaningful authentication and isolation test architecture, but source presence does not establish that every mounted handler has correct object-level permission semantics. The current route inventory intentionally refuses to certify this. The synthetic RLS probe does not establish that every real person/family-scoped table has forced RLS or equivalent query-level protection. A full per-route, per-resource authorization review and real PostgreSQL negative tests remain open.

## 5. PostgreSQL, migrations, and SQLite policy conflict

Positive source evidence:

- `.github/workflows/backend-tests.yml` provisions PostgreSQL 18, sets `TEST_POSTGRES_URL` to a local CI service database, builds a dedicated backend test image, and runs `ci/run-backend-tests.sh`.
- `.github/workflows/postgres-migration-validation.yml` provisions PostgreSQL 18, sets `DATABASE_URL` to a local test database, checks migration graph, exports route/security inventories, upgrades the schema, and runs PostgreSQL-specific integration tests.
- `backend/app/core/database_config.py` rejects SQLite in Railway runtime configuration and requires PostgreSQL URL normalization.
- `backend/app/core/config.py` currently defaults `database_url` to `sqlite:///./solenos.db` outside production/Railway. Production/Railway validation rejects SQLite.
- `backend/app/core/database.py` performs `Base.metadata.create_all` for local SQLite when not in Railway.
- The CI test runner executes the complete `backend/tests` suite, not only files suffixed `_postgres`.

**Policy conflict / defect P1-002:** David's execution constraint is PostgreSQL-only and prohibits SQLite. The repository still contains a SQLite default-development path and many test modules explicitly construct `sqlite://` engines/`StaticPool`. GitHub code search returned 73 matches for `sqlite://` and 55 files with `StaticPool` (search results are discovery evidence, not a complete parser-based count). This means the current test architecture is not uniformly PostgreSQL-only. Do not run SQLite tests as a workaround. The scope and migration plan for eliminating SQLite test use must be decided and implemented before claiming the no-SQLite constraint is satisfied.

**Migration risk:** 242 migration files exist. The repository contains migration-graph tests asserting one canonical head and revision reachability, plus CI jobs for migration validation. Neither the graph nor a clean upgrade was executed in this audit. Migration count is not evidence of drift by itself; clean-install and supported-existing-schema runs are still mandatory.

## 6. Test and CI inventory — actual status at audit time

### Frontend

- `package.json` defines 291 scripts; `npm test` chains 73 verification commands.
- `tsc --noEmit` and `next build` are configured scripts.
- Browser automation is split across 9 E2E files and 2 acceptance/smoke specs.
- The frontend `main` push at `de204f7c6459a1aa041cc43d778d15e9849faca4` has a `Frontend validation` workflow run, ID `52385102713`, observed as **queued**.

### Backend

- CI runs `python -m pytest -p quality_pytest_plugin backend/tests -q`, then validates quality results and executes additional measured benchmarks.
- PostgreSQL migration workflow checks migration graph and runs migration/integration gates against PostgreSQL 18.
- At backend HEAD `58995d8468c4635f4d2158ffe84a58c7b07562e7`, observed push runs:
  - PostgreSQL migration validation — run `52358257482`, **queued**.
  - Backend tests — main validation — run `52358257409`, **queued**.
  - Backend validation — run `52358257379`, **queued**.
  - Backup and recovery verification — run `52358257313`, **queued**.
  - Document lifecycle PostgreSQL integration — run `52358257385`, **queued**.
- The backend tests run `52358257409` had jobs `qwen-image-build` and `validation-start` both **queued** when checked.

**No test in this audit is marked passed or failed.** The workflows had not started; no completed logs or artifacts were available. Do not interpret queued as passed, failed, or skipped.

## 7. Accessibility and responsive baseline

Source-level accessibility work exists, including navigation accessibility components, display preference settings, dark-mode audits, and verification scripts. The display preference implementation and static assertions were committed before this audit. However:

- `npm run verify:display-preferences` has not been executed.
- No 200% text resize/reflow evidence at 320 CSS px was captured.
- No live browser route/viewport matrix was executed.
- No keyboard-only end-to-end run was executed.
- TalkBack, VoiceOver, and NVDA were not executed.
- Automated/static assertions cannot certify WCAG 2.2 AA.

Status: **NOT EXECUTED / HUMAN VALIDATION REQUIRED** for device and assistive-technology checks.

## 8. Defect and risk register

| ID | Severity | Finding | Evidence | State |
|---|---|---|---|---|
| P1-001 | BLOCKER | No local repository checkout or executable environment in this session; local working-tree status and all commands/tests remain unknown. | Container starts at `/`; no Git repository; prior clone DNS failure. | OPEN |
| P1-002 | HIGH | SQLite remains a default local DB path and is used by numerous backend tests, conflicting with PostgreSQL-only execution constraint. | `backend/app/core/config.py`, `backend/app/core/database.py`, SQLite references in backend tests. | OPEN |
| P1-003 | HIGH | Route inventory is deliberately review-required; static auth markers are not proof of per-object authorization. | Mounted-route inventory, security-enforcement inventory, test assertions. | OPEN |
| P1-004 | HIGH | PostgreSQL RLS test covers a synthetic probe table, not all tenant tables; live production-role posture has not been established. | `test_rls_policy_runtime_postgres.py` docstring and test setup. | OPEN |
| P1-005 | HIGH | No lint command is defined in frontend `package.json`; a reproducible lint gate is not established there. | `package.json` scripts object. | OPEN |
| P1-006 | HIGH | No baseline test, build, migration, or browser result is available because current CI runs are queued and no local checkout exists. | Workflow run IDs/statuses above. | OPEN |
| P1-007 | MEDIUM | 242 migrations increase graph/upgrade verification burden; current migration graph and clean PostgreSQL upgrade not executed. | Recursive backend tree; migration graph tests and CI workflow. | OPEN |
| P1-008 | MEDIUM | Workspace Community route exists while Community API is intentionally absent; route-level fail-closed behavior still needs browser verification. | Frontend route tree and `test_community_disabled.py`. | OPEN |
| P1-009 | MEDIUM | Responsive, keyboard, screen-reader, and 200% reflow baseline not executed. | No browser/device execution evidence. | OPEN |

Severity labels are audit prioritization, not a release certification.

## 9. Commands and checks actually executed

| Check | Actual outcome |
|---|---|
| GitHub repository metadata for both repositories | Returned successfully; both default branches are `main`. |
| GitHub current `main` commit metadata | Returned successfully for both repositories; exact SHAs above. |
| Recursive Git tree fetches | Returned successfully; neither tree was truncated. |
| GitHub source-file reads | Completed for ledger, package manifest, frontend API client, workspace layout/shell, backend main/v1/database/config, route inventory scripts/tests, migration graph tests, security tests and CI workflows. |
| GitHub code search for SQLite usage | Returned 73 `sqlite://` matches and 55 `StaticPool` file matches. |
| Local `pwd`, directory listing, `git status --short --branch` | Executed; no repository checkout; Git reported not a repository. |
| Frontend npm test/typecheck/build | NOT EXECUTED — no checkout/runtime dependencies. |
| Backend pytest | NOT EXECUTED — no checkout/runtime dependencies. |
| Alembic heads/upgrade | NOT EXECUTED — no local PostgreSQL test service. |
| Browser E2E/responsive/axe | NOT EXECUTED — no running application/browser session. |
| Production DB access/write | None performed. |
| Deployment | None performed. |

## 10. Phase 1 exit gate

**NOT MET.** Remaining required work includes:

1. Establish an authorized executable checkout on the current `main` branches and record clean/dirty status before edits.
2. Complete runtime route export and review every mounted endpoint's authn/authz, resource ownership, write set, and indirect disclosure paths.
3. Complete the frontend callsite → backend handler → service → database entity → test trace for each caregiver surface.
4. Inspect the actual PostgreSQL schema, constraints, indexes, RLS policies, grants, triggers, retention, and migration drift using an isolated PostgreSQL database.
5. Resolve the SQLite-vs-PostgreSQL-only constraint across test fixtures and local configuration; do not silently run SQLite.
6. Run the baseline frontend verification chain, typecheck, build, backend suite, migration validation, and PostgreSQL integration tests; capture exact outputs.
7. Execute responsive and accessibility baseline checks; keep manual assistive-technology testing marked human-required.
8. Reconcile all findings into stable defect IDs with reproduction status and severity.

**Next action:** establish an executable repository checkout and isolated PostgreSQL test environment; then run baseline checks before changing product behavior. Do not advance to Phase 2 until Phase 1's exit gate is evidenced or explicitly waived by the product owner.


## 4.1 Critical workflow handler spot checks (source only)

The following high-impact handlers were inspected at backend main `58995d8468c4635f4d2158ffe84a58c7b07562e7`. These spot checks support the domain map; they do not replace a complete route-by-route authorization review or executed PostgreSQL tests.

| Workflow | Handler/source evidence | Source-level observation | Remaining proof |
|---|---|---|---|
| Daily Care write | `backend/app/api/v1.py:_save_daily_capture_event`, `create_daily_care_entry` | Derives/validates person and caregiver against the request session, requires full-record access and `add_evidence`; strips caller-supplied legacy `source` label so attribution is not trusted from the client. Both natural-language and structured entry routes converge on the same writer. | Execute cross-person forged-ID tests and persistence/retrieval tests on PostgreSQL; inspect the entire writer transaction and downstream worker behavior. |
| Daily Care history | `backend/app/api/daily_care_intelligence.py:daily_care_history` | Uses server-derived `_identity`; returns page and explicit history/source truncation metadata instead of implying the bounded result is exhaustive. | Test deep pagination, source truncation, stale source handling and large records on PostgreSQL. |
| LCR context | `backend/app/api/care_continuity.py:read_lcr_context` | Uses scoped identity and `view_lcr`; validates bounded per-source offsets and requires explicit history/search intent when offsets are supplied. | Verify all underlying source queries, cross-person isolation and retrieval beyond recent conversation windows. |
| Document extraction | `backend/app/api/document_extract.py:extract_document` and `document_lifecycle.py:extract_saved_document` | Legacy upload route validates bearer session and live `view_documents` permission; saved-document extraction filters Evidence by active person and verifies immutable source bytes before reuse. | Exercise upload, retry, corrupted bytes, revoked permission and analysis retrieval against PostgreSQL/object storage. |
| Companion review | `backend/app/api/companion_review.py:review_qwen_assistance_proposal` | Proposal lookup is bound to active person and caregiver; acceptance requires explicit permissions, locks grant state, verifies job/output/safety review state and keeps proposal distinct from accepted LCR assertion. | Execute accept/reject/replay/revocation races and verify LCR state plus audit lineage in PostgreSQL. |
| Appointment workspace | `backend/app/api/appointment_workspace.py:create_appointment_workspace` | Uses scoped identity and explicit `add_evidence`; validates linked evidence references and appointment ownership; uses request fingerprint/idempotency. | Execute replay, conflicting idempotency key, cross-person reference and revision history tests on PostgreSQL. |
| Handoff drafts and sharing | `backend/app/api/handoff_drafts.py`, `backend/app/api/handoffs.py:create_handoff` | Draft reads/writes are filtered by person and caregiver and require handoff/document permissions. Sharing checks consent, recipient linkage and scopes the handoff to the active person. | Exercise consent revocation, recipient isolation, expired/revoked shares, stale source snapshots and delivery/acknowledgment lifecycle. |
| Open Loops | `backend/app/api/open_loops.py:create_loop` | Requires `manage_responsibilities`, validates evidence/source/caregiver references within the active person, requires explicit deadline source, and checks idempotency payload fingerprints. | Exercise dependency graph concurrency, cross-person references, replay and full lifecycle transitions in PostgreSQL. |

### Specific security caveat

The inspected handlers generally show explicit server-derived scope and permission checks, but the route inventory itself correctly marks authorization review as required. The sample above does not prove all other handlers, nested services, indirect disclosures, background jobs, or every database query are scoped correctly. Do not downgrade P1-003/P1-004 based on these source samples.
