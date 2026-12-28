# Task-Adaptive Care Experience

**Capability ID:** TACE-001  
**Status:** Implemented in the frontend navigation layer; runtime acceptance remains subject to executed verification.  
**Owner:** SolenOS product owner  
**Domain:** Caregiver workspace presentation and navigation

## Purpose

Present the existing SolenOS workflow that matches the task the caregiver explicitly chooses. Reduce the effort required to locate the right tools without creating separate care records or weakening access to the complete Living Care Record.

## Task-to-workflow map

| Explicit task | Existing route | Existing workflow |
|---|---|---|
| Add a care update | `/workspace/daily-care` | Natural-language capture and existing structured capture options |
| Investigate information | `/workspace/care-continuity/clarification` | Open questions, conflicting reports and original evidence review |
| Prepare for an appointment | `/workspace/appointments` | Appointment preparation, during-visit and after-visit workflow |
| Prepare a care handoff | `/workspace/handoffs` | Source-aware handoff draft, review and sharing controls |

## Non-negotiable invariants

1. Task selection is explicit and caregiver-controlled.
2. The route selected determines the task presentation; inactivity, time since last visit, interaction frequency, telemetry, or inferred engagement must never select a task or reduce access.
3. The interface must not infer emotional state, willingness, intelligence, or capacity from non-interaction.
4. Task navigation changes presentation and route only. It does not create, modify, resolve, supersede, or delete care facts.
5. All task views continue to use the same Living Care Record and existing domain workflows.
6. Evidence, provenance, event time, record time, uncertainty, conflicts and correction lineage remain governed by their existing source contracts.
7. A concise task view must not imply that its contents are complete when source retrieval is partial or unavailable.
8. Existing authorization, consent, sharing review and person-scoping boundaries remain unchanged.
9. Task switching must not be represented as preserving an unsaved browser-only draft unless that preservation is implemented and verified by the owning workflow.
10. All task routes remain reachable independently; the task navigation is an additional entry point, not a replacement for the main navigation.

## Presentation contract

- Today offers four clearly labelled task entry points.
- Each task page identifies its current task and offers an optional, collapsed switch-task control.
- On small screens, the task entry cards stack into one column.
- Keyboard focus remains visible; links use semantic navigation and expose the current route with `aria-current`.
- Existing documents and Care Assistant entry points remain available separately from the four task modes.

## Explicitly out of scope

- Caregiver capacity scoring or inference.
- Automatic adaptation based on inactivity or interaction patterns.
- A new source of truth, new care record, or backend schema.
- Replacing the existing appointment, handoff, evidence or capture workflows.
- Claiming unsaved draft continuity across route changes.
- Deployment or production configuration changes.

## Acceptance criteria

- The four task choices route to the exact existing workflow paths above.
- The current task is identified on each of the four task pages.
- Task switching is user-initiated and keyboard accessible.
- Responsive layout is usable at narrow mobile widths and desktop widths.
- The navigation component has no dependency on adaptation policy, caregiver activity history, or capacity signals.
- Existing workflows continue to own their data, persistence, evidence and permission behavior.
- Automated contract checks pass, followed by frontend typecheck/build and manual route checks before declaring full acceptance.

## Change record

- 2026-12-28: Added explicit task entry points and optional task switching to the four existing caregiver workflows. No backend or database change.
