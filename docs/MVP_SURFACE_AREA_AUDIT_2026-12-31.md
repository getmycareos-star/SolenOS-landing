# MVP Surface-Area Audit — 31 December 2026

**Scope:** Read-only inspection of frontend main after the MVP scope reset. No routes, components, data or migrations were deleted or changed by this audit.
**Frontend main inspected:** `5bc1e56f058e3b5279d1d8a1b3fb63c73b941711` before the scope-reset documentation commit; current home page blob inspected at `aa80ee5232e541f9fd4741b863804adc92c55477`.

## 1. Confirmed primary caregiver entry

`src/app/workspace/page.tsx` is the current workspace home and mounts:
- `TaskAdaptiveNavigation` (launch mode);
- `FirstUseOrientation`;
- `TodayAttentionQueue`;
- `LCRCurrentUnderstanding`;
- `TodayRecentActivity`;
- `UpcomingAppointmentSummary`;
- secondary links to Documents, Companion, Care Continuity and caregiver workload settings.

This is a real integrated home experience, but it exposes a broad operational surface. The MVP reset does not require removing the attention queue or appointment summary. It requires checking whether each item reduces caregiver effort and whether it is dependable.

## 2. Primary workflow routes found

| Route | Observed purpose | MVP disposition |
|---|---|---|
| `/workspace` | Current care understanding, attention queue, recent activity, upcoming appointments | Keep; simplify only after usability evidence |
| `/workspace/daily-care` | Capture a care update | Keep |
| `/workspace/continuity`, `/workspace/care-continuity` | Care history/current understanding and related views | Keep one clear entry; inspect overlap before any removal |
| `/workspace/companion` | Ask questions about the care record | Keep |
| `/workspace/documents` | Upload/find/review care documents | Keep |
| `/workspace/appointments` | Appointment record and preparation | Keep basic workflow; defer protocol expansion |
| `/workspace/timeline` | Find past events | Keep if it is the canonical history view; inspect overlap with continuity |
| `/workspace/open-loops` | Responsibility/follow-up management | Simplify to only caregiver-visible unresolved follow-ups |
| `/workspace/handoffs` | Prepare/share summaries, incoming handoffs and responsibilities | Keep only the reviewed family-summary use case for MVP; professional/advanced handoff expansion deferred |
| `/workspace/reminders` | Reminder management | Keep only if it supports core appointment/follow-up workflow |
| `/workspace/notifications` | In-app notifications | Keep basic system feedback; not a standalone product pillar |
| `/workspace/settings` | Account, privacy, access and caregiver settings | Keep essential account/privacy/access controls; defer advanced workload analytics |
| `/workspace/community` | Community | Feature-flagged and redirects to home when disabled; deferred |
| `/workspace/plugins` | External integrations, including calendar | Defer external integrations unless one is already essential to a validated workflow |
| `/workspace/more` | Secondary navigation aggregation | Keep as navigation only; do not add product scope here |

The repository tree also contains additional care-continuity subroutes, record and navigation routes. Route existence does not prove that a route is linked from current navigation or that it is safe to remove.

## 3. Confirmed complexity visible in the current home

The home page imports both `TodayAttentionQueue` and `TaskAdaptiveNavigation`. The queue's response contract currently spans open loops, reminders, responsibility transfers, handoffs, appointments, Daily Care review, document review and Companion proposal review, plus ownership, assignment, delegation, dependency, workload and paging metadata.

This is materially broader than a simple MVP attention surface. Do not delete the queue or its backend sources blindly: some entries may be essential follow-ups and source integrity must remain intact. The next audit must identify which source types actually appear in the live caregiver workflow, their ownership and tests, and whether the UI can present a smaller subset without losing obligations.

Task navigation currently presents quick update, appointment preparation, family handoff and history as explicit tasks. Its code also protects unsaved form state during task switching. Preserve that recovery behavior if the navigation is simplified.

## 4. Confirmed non-MVP surfaces

- Community is guarded by feature flags and redirects to workspace when disabled.
- Plugin integrations are a distinct route and include external calendar integration behavior; this is outside the MVP unless caregiver evidence proves otherwise.
- Handoffs page currently mounts the sharing workflow, incoming handoff inbox and care responsibilities panel. The MVP keeps reviewed family summaries, not the entire generalized coordination surface.
- Settings includes caregiver workload/support concepts. Basic access/privacy settings remain mandatory; workload analytics and advanced adaptation are deferred.

## 5. Safe next reductions — not yet executed

1. Inspect `WORKSPACE_PRIMARY_NAVIGATION` and `WORKSPACE_SECONDARY_NAVIGATION` definitions, all route references and deep links.
2. Determine whether Timeline and Care Continuity duplicate the same caregiver job; choose one canonical history entry only after tracing their data and user journeys.
3. Inspect the actual Today Attention Queue backend source contract and tests. Decide which source types belong in the first caregiver release; retain any unresolved responsibility needed for safety.
4. Split the Handoffs page into the one supported family-summary path and deferred coordination surfaces without changing authorization or sharing semantics.
5. Confirm whether external plugins/calendar integration is exposed to ordinary MVP users; hide only through existing feature flags if it is not validated.
6. For each candidate removal, search imports, links, redirects, API calls, test coverage and persisted data dependencies before touching code.

## 6. Not established by this audit

This audit does not establish:
- actual usage frequency or caregiver value of any surface;
- which routes are deployed or reachable in the current live deployment;
- whether every route is linked in navigation;
- whether all API contracts and permission checks pass;
- whether components can be safely removed;
- production readiness or caregiver retention.

**Decision:** Scope reset is documented. No destructive cleanup is justified yet. Continue with dependency-aware navigation and workflow audit, then make small reversible UI reductions backed by tests.
