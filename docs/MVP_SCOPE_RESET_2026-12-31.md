# SolenOS MVP Scope Reset — 31 December 2026

**Decision:** Freeze net-new feature expansion and validate the smallest coherent caregiver product.
**Canonical companion:** Backend `docs/MVP_SCOPE_RESET_2026-12-31.md`.

## Product outcome

A family caregiver can capture scattered care information, return later to understand what changed and what remains uncertain, and explain the current situation to another family caregiver without maintaining another administrative system.

The MVP is a Living Care Record, not a care-management operating system.

## Keep in the caregiver-facing MVP

1. **Capture:** plain-language care updates and observations, with source/reporter/time preserved when known.
2. **Living Care Record:** current understanding, relevant history, changes, evidence, corrections and uncertainty.
3. **Companion:** retrieve and explain information from authorized LCR context. Suggestions that change the record remain reviewable proposals.
4. **Documents:** upload, extract candidate information, review it, and retain source traceability. Extraction never silently becomes a verified fact.
5. **What matters now:** a compact view of upcoming appointments and genuinely unresolved follow-ups—not a task dump.
6. **Appointments:** basic record, date, reminder/preparation and caregiver-reported outcome/follow-up.
7. **Family summary:** source-linked summary, caregiver review and explicit sharing using the existing authorized family-sharing path.

## Keep trust foundations

Authentication, person scoping, server-side authorization, least-privilege access, consent, provenance, correction history, uncertainty preservation, AI review gates, reliable persistence and basic audit/recovery are mandatory. Do not weaken them to reduce scope.

Reuse existing backend services and data owners. Do not create parallel stores or duplicate policy/identity/audit systems.

## Simplify

- One obvious caregiver entry path per workflow.
- One understandable current-care view; avoid exposing internal engines, graphs or scoring.
- Basic appointment and follow-up behavior; no more lifecycle complexity without observed need.
- One reviewed family-summary flow; no second universal handoff product.
- One useful Companion retrieval path; no new agents, model layers or autonomous loops without measured evidence.
- Remove dead navigation and hide/deactivate non-MVP surfaces only after confirming route, deep-link and data dependencies. No destructive deletion in this scope-reset change.

## Defer

- Universal appointment generation protocol expansion and external booking/provider integrations.
- Professional accounts, credential verification, professional dashboards and professional-specific access workflows.
- Universal Care Handoff Engine expansion, arbitrary reporting-window workflows and complex recipient acknowledgement machinery.
- Advanced delegation, workload scoring, capacity prediction and care coordination automation.
- Broad dependency orchestration beyond correctness of current user workflows.
- Community, marketplace, resource directory, financial assistance and training platform.
- Additional AI agents/providers, autonomous actions and complex memory infrastructure.
- Enterprise SSO, organization administration and certification programmes.

Existing code is not automatically removed. Deferral means no new work on these capabilities during MVP validation.

## Validation gate (30–60 days)

Test with real target family caregivers. Observe whether they can:
- capture a real care update;
- return and understand what changed;
- retrieve a relevant fact/uncertainty;
- use a summary to explain care to another family caregiver;
- voluntarily return after a new care event.

Measure successful completion, time-to-retrieval, correction rate, understanding of source/uncertainty, repeat use and reported administrative burden. Sign-ups and positive feedback alone do not prove retention or value.

## Change gate

Every proposed feature must name the observed caregiver problem, current screen/API/data path, smallest testable change, acceptance test, privacy/integrity impact, maintenance cost and explicit non-goals. Otherwise it is deferred.

## Immediate instruction

Stop Phase 2 feature expansion. Do not add professional identity, universal handoff, appointment automation or new orchestration infrastructure. Next work is a non-destructive audit of mounted caregiver paths, duplicate/legacy paths, dead modules and unnecessary navigation. Do not delete code or consolidate schemas without dependency evidence and regression coverage.

**Scope status:** Locked for MVP validation. This is not a claim that the current application is complete, secure, production-ready or validated with caregivers.
