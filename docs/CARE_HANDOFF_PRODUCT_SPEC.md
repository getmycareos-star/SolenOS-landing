# SolenOS Care Handoff Product Specification

Status: implementation contract and gap register; not a claim of clinical validation.

## Product location and entry

- Care Handoff is entered and prepared only inside AI Companion.
- Entry sequence: Create care handoff → Family caregiver or Professional → Taking over today or Full care overview.
- Appointment preparation and follow-through is a separate workflow in AI Companion, never a handoff purpose.
- There is no standalone Care Handoffs page or workspace navigation item. Legacy URLs redirect to AI Companion.
- Notifications and notification preferences belong in Settings. Deep care continuity is backend/database infrastructure, not a caregiver-facing page.
- A handoff draft is not shared automatically and does not modify the Living Care Record (LCR).

## Shared trust contract

1. Read from server-authorized, person-scoped LCR sources only.
2. Never treat Community posts, Companion messages, prior AI output, or derived analysis as authoritative care evidence.
3. Preserve source table/type, source ID, timestamp, epistemic status, and stale warnings.
4. Keep observed facts, caregiver/patient reports, professional findings, interpretation, uncertainty, conflicts, and missing information distinct.
5. Empty bounded results mean “no records returned from these sources in this window,” not “this fact does not exist.”
6. Do not fabricate names, diagnoses, medication details, allergies, clinical thresholds, contacts, appointments, action owners, deadlines, or care-plan instructions.
7. Review is required before sharing. Editing a draft invalidates any prior review confirmation.
8. Sending is not receipt. Record recipient receipt, clarification, acceptance/decline, and any unaccepted responsibility separately.
9. Creating, reviewing, sharing, accepting, acknowledging, revoking, and completing an action are distinct audited events.
10. LCR corrections are append-preserving; a handoff snapshot must retain the source version and not overwrite the source.
11. Unresolved conflicts must remain visibly unresolved. Preserve the linked caregiver assertions separately with their own attribution; never merge them into one account or select a winner.
12. If any source within the selected sharing scope is partial, unavailable, restricted, or failed, the shared snapshot must say it is incomplete. Require the caregiver to acknowledge the listed limitations before approval, and state that missing information is not a negative finding.

## Family handoff template

Title: **SolenOS Family Care Handoff** — Living Care Record · Family Edition.

Required sections:
1. What matters most right now — concise current situation, immediate needs, and what the next caregiver must know.
2. How the person is doing — today, changes from documented baseline, uncertainty.
3. How to care for them — daily routine; communication and sensory preferences; comfort; known distress triggers and previously helpful responses.
4. Health and medication information — documented concerns; recorded medication information, its source, and review status; allergies/reactions or explicitly unknown; appointments and clinician-provided instructions.
5. What needs to happen next — action, named owner, due time/date or follow-up condition, status, outcome.
6. Safety and when to seek help — documented safety needs, care-plan watch-outs, authorized escalation instructions, verified contacts.
7. Family coordination — primary and backup caregiver, availability, next check-in, practical support.
8. Handoff acceptance — review confirmed, responsibilities understood, unresolved items and escalation contacts, sender/receiver names and timestamps.

Plain language is the default. Do not include information that the recipient is not authorized to see.

## Professional handoff template

Title: **SolenOS Professional Care Handoff** — Living Care Record · Professional Edition.

Required sections:
1. Executive summary/current situation and reason for transfer.
2. Relevant history and baseline, including source/date for diagnoses and documented change from baseline.
3. Evidence and provenance register with source ID, author/reporter, timestamp, evidence status, conflict and correction history.
4. Medication reconciliation: recorded list with source and verification status, strength/dose/route/frequency when sourced, OTC products, allergies/reactions, authorised changes, discrepancies, resolution owner and status.
5. Clinical and functional information: measurements with units/context/time/source; symptoms/events; cognition/communication; mobility/ADLs; nutrition/hydration; sleep/mood/behaviour; equipment/environment.
6. Active problems, risks, uncertainty and missing information, with evidence, response, owner and deadline.
7. Authorised care plan, delivered care, recorded response, pending tests/consultations, unresolved decisions and existing escalation instructions.
8. Action register with owner, deadline, status and outcome.
9. Person-centred/family context and authorised contacts.
10. Transition-specific details: sending/receiving setting, reason, course/interventions, discharge instructions, follow-ups, pending results and equipment/supplies.
11. Contingency plan based only on documented, authorised instructions.
12. Record integrity: source record IDs/versions, generated timestamp/timezone, last verification, stale information and gaps.
13. Receipt/acceptance: sender/receiver, timestamp, effective responsibility-transfer time, critical items confirmed, questions, unaccepted actions and acceptance status.

Professional content must distinguish clinician-assessed status from caregiver report and from “not assessed.” It is a communication aid, not the official clinical record or a replacement for professional assessment/local policy.

## Two handoff purposes

- **Taking over today:** short time-bounded handoff. Prefer recent information, current open items and the next shift/day; preserve older items only when relevant and label them.
- **Full care overview:** broader longitudinal context, baseline, preferences, decisions/outcomes, unresolved questions, information gaps, actions, and provenance. A bounded query is never represented as the entire history.

## Separate appointment workflow in AI Companion

Appointments have their own entry point and three connected stages: prepare before the visit, capture notes during the visit, and reconcile outcomes/follow-through after the visit. This is not a handoff purpose and must not be routed through the handoff-draft endpoint.

The workspace collects visit purpose and logistics, three prioritized concerns, changes/symptoms, medication questions, relevant history/questions, practical arrangements, caregiver reports, clinician findings, decisions/instructions, unanswered questions, medication discrepancies, pending results/referrals, family summary, and follow-up actions with owner/due date/status. It must preserve the distinction between caregiver report, clinician-authored/documented information, and AI suggestions.

**Current implementation and release limitation:** the frontend now loads and saves a separate appointment workspace through `/api/v1/appointment-workspaces`, including versioned updates and an explicit LCR non-reconciliation boundary. Backend implementation and migration are in draft PR #212 and are not yet merged or verified live on Railway. The frontend now requests a bounded read-only preparation brief from `/api/v1/appointment-workspaces/preparation-brief`, which returns source IDs, epistemic status, recent events, appointment records, and explicit unavailable-source coverage. The endpoint and schema migration are in backend PR #212 and are not yet confirmed live on Railway. Saving the workspace does not reconcile it into canonical LCR facts. Do not describe this as production-ready until backend CI, migration validation, deployed authenticated create/read/update/revision tests, cross-person denial, and a source-grounded LCR preparation brief are verified.

## Source coverage and launch gates

Backend PR #203 is merged and adds audience-specific template coverage. The deployed endpoint version must still be verified on Railway before relying on that response shape. Backend PR #204 is merged and adds person-scoped care events, care transitions, appointments, and actions. Backend PR #205 is merged and adds separate event/record/due timestamps, preserves active baseline facts outside the event window, and labels superseded facts rather than presenting them as current. Action records are included only when their linked evidence belongs to the requesting caregiver; another caregiver's private evidence is excluded.

Daily Care, document contents, medication/allergy adapters, routine/preferences, contacts, measurements, and verified professional identity are not to be shown as available until their person-scoped persistence/access paths are tested. An appointment record is not evidence that medication information has been reconciled. Community is not an authorised source.

The UI must show template sections even when they are unavailable, but label coverage explicitly. “Partial”, “no records returned”, “unavailable”, and “not assessed” are not interchangeable.

Before production use, prove:
- authenticated same-person source retrieval and cross-person denial;
- source snapshot/version and stable source IDs;
- stale/conflicting/missing data preserved;
- action owner/deadline/outcome persistence without auto-completion;
- sender review, recipient authorization, expiry/revocation and least-privilege access;
- durable receipt, clarification, accepted/declined status and accountability;
- document-byte access authorization if attachments are included;
- audit event persistence and failure-closed behavior;
- end-to-end tests against the deployed backend and database.

Current implementation status: the draft PR embeds source-grounded preparation, explicit sender review, family sharing through the existing authorized handoff API, expiry/revocation, incoming receipt and acceptance inside AI Companion. Professional sharing is deliberately disabled until SolenOS can verify professional identity and role authorization. Draft preparation remains read-only; the separate handoff API performs sharing. Remaining source adapters and live end-to-end verification are explicit gaps.


## Universal Care Handoff Engine and temporal reporting periods

The system-owned Universal Care Handoff Engine remains the sole authority for selecting authorized LCR sources, applying the reporting window, assembling the complete source-linked entries, and disclosing coverage. Family and professional handoffs use different presentation priorities over the same authorized source model. A separate, optional Qwen language step may write a short plain-English overview from the complete selected set. It cannot select or omit sources, change source entries, resolve conflicts, infer diagnoses or causes, create care instructions, or present a caregiver report as a professional finding. Every overview statement and key point must cite source references already included in that draft; the backend rejects references outside that set. The overview is always a draft for caregiver review, not a verified care fact. If Qwen is unavailable or the selected set is too large for a complete single-pass overview, SolenOS shows the original source-linked entries and clearly says that no short overview was prepared.

Supported standard reporting periods are 7, 30, 60, 90, 120, 240 and 365 days. The same engine accepts custom periods from 1 through 365 days. Rolling periods end at generation time. The backend also accepts fixed, timezone-aware start/end boundaries, rejects naive, reversed, future-ending or over-365-day ranges, and derives the duration from the actual fixed boundaries. The selected period is not a deletion boundary: active unresolved matters and relevant historical context remain eligible under their source adapter rules.

Period presentation profiles move from detailed event-level continuity (7 days) through event chronology/recurrence (30–90 days), longitudinal milestones (120 days), major events/open threads (240 days), and annual milestones/open threads (365 days). Individual source records remain individually traceable; repeated events are not converted into diagnoses. Partial or unavailable source coverage is disclosed. No records returned is never described as proof that nothing happened.

Preparation remains read-only. Review, approval, recipient authorization, delivery, receipt, acknowledgement and revocation remain separate operations. A prepared or delivered snapshot is not the LCR and is not silently rewritten.


## Generated handoff document experience

The generated document is the centre of the review experience for both family and professional audiences. It is a readable, printable care document rather than a chat transcript or dashboard. Its opening details identify the care recipient, intended recipient, recipient type, reporting period, preparation date and time, and purpose.

The document begins with a short plain-English overview when the complete selected source set can be safely summarized. Family wording prioritizes practical care, recent changes and follow-up. Professional wording prioritizes a neutral chronology, who reported each change, recorded information and unanswered questions. The original source-linked entries remain available below the overview. Source dates, reporter details, corrections and other supporting information are available in expandable details instead of being placed in every paragraph.

The document must disclose when a short overview could not be prepared. It must never summarize only part of the selected source set while implying that it covered everything. Empty or unavailable sections are disclosed in a compact expandable area; missing information is never described as proof that nothing happened.

The visible lifecycle is explicit: **Ready for review**, **Approved to share**, and **Shared**. Preparing a document does not send it. A shared document says that recipient acknowledgement may still be pending. Professional documents can be reviewed and printed, but direct delivery remains disabled until the recipient's identity and professional role can be confirmed.
