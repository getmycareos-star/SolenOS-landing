# Caregiver UI Plain-Language Standard

**Status:** Required product standard  
**Audience:** Every person using SolenOS as a family caregiver  
**Applies to:** Every caregiver-visible screen, interaction, message, and generated response  
**Current interface language:** English only. This standard does not authorize localization or a language selector.

## The rule

A family caregiver must be able to understand every part of SolenOS without knowing healthcare administration, software, AI, data, or research terminology. Write as a calm, capable person speaking to another person—not as a technical system describing itself.

Use short, familiar words and direct sentences. Prefer one idea per sentence. Explain what happened and what the caregiver can do next. Never make the caregiver decode an internal label.

## Required writing behavior

1. **Use everyday words.** Prefer “notes,” “details,” “what happened,” “what changed,” “who shared this,” “needs checking,” and “not recorded.”
2. **Speak plainly and directly.** Prefer “We couldn't load your care information. Try again.” over “The retrieval operation failed.”
3. **Name the person and action.** Say who shared, noticed, checked, changed, or needs to do something when that is known.
4. **Explain uncertainty.** Say “We don't have enough information to tell” or “These reports are different.” Never turn missing information into a negative finding.
5. **Explain time clearly.** Distinguish “When it happened” from “When it was added” if they differ. Do not imply that the save date is the event date.
6. **Keep the caregiver in control.** Say “Review,” “Change,” “Remove access,” or “Add a note.” Do not imply SolenOS has taken an action that the caregiver has not approved.
7. **Be respectful.** Do not blame, shame, scold, pressure, or describe a person as a problem. Avoid “you failed,” “non-compliant,” “poor historian,” and similar language.
8. **Keep safety precise.** Do not soften urgent safety instructions into vague reassurance. Use clear action words and explain when a healthcare professional or emergency service should be contacted.
9. **Do not overstate certainty.** “May be changing” is not “is getting worse.” “Reported as given” is not “confirmed given.”
10. **Preserve original words.** Caregiver notes and quoted document text must remain unchanged and clearly identified as source wording. Plain-language rules must not rewrite evidence.
11. **Avoid unexplained abbreviations.** Spell out terms the first time. Use common abbreviations only when they are widely understood by the intended audience and needed for clarity.
12. **Do not expose system language.** Never show internal feature names, database terms, model names, IDs, status codes, logs, or implementation details to caregivers.

## Words and phrases to avoid in caregiver UI

Do not use these as labels or explanations: epistemic status, provenance, reconciliation, assertion, schema, payload, telemetry, inference, retrieval, extraction pipeline, lineage, metadata, audit trail, endpoint, API, JSON, OCR, fingerprint, migration, idempotent, backend, frontend, database, LCR, Delta Engine, Qwen, AI Companion, open loops, longitudinal, baseline coverage, observation window, assessment coverage, confidence score, candidate projection, or technical status names.

Use the matching plain phrase where it preserves the meaning:

| Avoid | Say instead |
|---|---|
| Provenance / source attribution | Where this information came from / Who shared this |
| Evidence | Notes and documents that support this information |
| Reconciliation | Checking reports and updating care information |
| Epistemic status | What is known, unclear, or not recorded |
| Retrieval | Finding earlier care information |
| Open loops | Things that still need attention |
| Longitudinal history | Care history over time |
| Baseline coverage | How much earlier information is available |
| Observation window | Time period being looked at |
| Assessment coverage | What information was checked |
| Significance assessment | Review of why a change may matter |
| Correction lineage | Earlier information and its corrections |
| Pending | Waiting for review / Not yet confirmed (choose the accurate meaning) |
| Failed | Could not be completed |
| Unavailable | Not available right now |
| Partial | Only some information is available |
| Inferred | Possible explanation |

## Requirements by UI surface

- **Navigation and page titles:** Name the caregiver task, not the internal system or engine.
- **Buttons:** Start with a clear verb: “Save update,” “Review details,” “Try again,” “Share summary.”
- **Forms:** Ask one clear question at a time. Explain why a sensitive or optional detail is requested. Mark optional fields.
- **Empty states:** Say what is not here yet and how to add it, without implying the caregiver did something wrong.
- **Loading states:** Say what is loading in familiar terms. Do not expose internal process names.
- **Errors:** Explain what the caregiver can do. Never display raw server errors, stack traces, IDs, or status codes.
- **Success states:** Only say “Saved,” “Shared,” or “Updated” after the server confirms that action.
- **Notifications:** State what changed, when, and whether the caregiver needs to act. Avoid alarmist or vague alerts.
- **Review and correction:** Explain the difference between accepting, correcting, disputing, and asking for follow-up in ordinary words.
- **Appointments and handoffs:** Use clear language about what is planned, what was reported, what was confirmed, and what remains unknown.
- **Documents:** Distinguish the original document, text read from it, and details that still need caregiver review.
- **AI-generated text:** Sound natural, brief, and grounded in saved information. Identify uncertainty and sources. Never describe internal AI steps.
- **Accessibility text:** Screen-reader labels, descriptions, tooltips, dialogs, and keyboard instructions follow the same plain-language standard.

## Content acceptance checklist

A caregiver-facing string is not ready until all are true:

- A person unfamiliar with SolenOS can understand it on first reading.
- It uses familiar words and one clear idea at a time.
- It says what is known and what is not known without overstating either.
- It does not expose internal terminology, codes, IDs, or raw errors.
- It tells the caregiver what they can do next when an action is needed.
- It does not imply a save, share, clinical conclusion, or completed action without proof.
- It is respectful and does not add unnecessary pressure.
- It works when read aloud and with a screen reader.

## Enforcement

- All caregiver-visible UI source is covered by `npm run verify:caregiver-language-boundary` and the whole-UI language scanner.
- Add regression examples whenever a new internal term or user-visible failure path is discovered.
- Review rendered screens as well as source strings. A passing vocabulary scan does not prove that the wording is clear in context.
- Preserve the English-only product-scope freeze. Do not add language selection or localization as part of plain-language work.
- If a technical term is genuinely necessary for a caregiver to act safely, explain it in one short sentence at the point of use.

**Acceptance principle:** If a caregiver has to ask what a SolenOS label means, the label is not finished.
