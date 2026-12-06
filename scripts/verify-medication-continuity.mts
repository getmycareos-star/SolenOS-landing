import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const panel = await readFile(new URL("../src/components/mvp-workspace/MedicationContinuityPanel.tsx", import.meta.url), "utf8");
const capture = await readFile(new URL("../src/components/workflows/StructuredDailyCapture.tsx", import.meta.url), "utf8");
const page = await readFile(new URL("../src/app/workspace/care-continuity/page.tsx", import.meta.url), "utf8");

assert.match(panel, /\/care-continuity\/medications\/intelligence/,
  "care information must load the person-scoped medication continuity assessment");
assert.match(panel, /Different instructions are recorded/,
  "caregivers must see unresolved medication instruction conflicts");
assert.match(panel, /Missing information does not mean an instruction was never given/,
  "missing fields must not be presented as proof that an instruction does not exist");
assert.match(panel, /A connection to a medicine has not been established/,
  "reported possible side effects must not be presented as medication causation");
assert.match(panel, /SolenOS does not change prescriptions or recommend dose changes/,
  "caregiver UI must state the no-prescribing boundary");
assert.match(panel, /Reported doses withheld/,
  "withheld doses must not be merged into missed-dose reports");
assert.match(panel, /Reported treatment changes/,
  "reported medication changes must remain visible for confirmation");
assert.match(panel, /More than one record for the same medicine/,
  "possible duplicate medication records must be surfaced without merging");
assert.match(panel, /Reported doses given/,
  "reported administration history must be visible separately from missed doses");
assert.match(panel, /Dose:/,
  "reported administered amounts must remain visible in medication history");
assert.match(panel, /Medication questions still to confirm/,
  "unresolved medication questions must be visible to caregivers");
assert.match(panel, /Medication notes from appointments/,
  "appointment medication context must be visible separately from current instructions");
assert.match(panel, /not confirmed current medication instructions/,
  "appointment notes must not be presented as verified current prescriptions");
assert.match(panel, /record\.entered_by/,
  "appointment medication notes must show a caregiver label rather than an internal caregiver ID");
assert.match(panel, /Related medicine information from the same document/,
  "appointment notes must show only medication assertions linked by the same persisted evidence");
assert.match(panel, /Earlier saved appointment note/,
  "historical appointment workspace revisions must remain visibly historical");
assert.match(panel, /do not confirm that the instructions are current or correct/,
  "evidence linkage must not be presented as clinical verification");
assert.match(panel, /Entered by/,
  "medication reports must show caregiver attribution");
assert.match(panel, /Where this information came from/,
  "medication instructions must expose source lineage and timestamps");
assert.match(panel, /Reported status:/,
  "caregivers must see the recorded medication status in plain English");
assert.match(panel, /Review this medication change/,
  "pending medication changes must have a dedicated caregiver review path");
assert.match(panel, /unmatchedMedicationQuestions/,
  "unmatched medication reports must remain visible rather than disappearing from the medication list");
assert.match(panel, /Link this report/,
  "caregivers must be able to explicitly link an unmatched report to a medication record");
assert.match(panel, /questions\.map/,
  "multiple open change questions for one medication must each remain reviewable");
assert.match(panel, /draftKey/,
  "each medication change question must keep an independent review draft");
assert.match(panel, /What did they confirm\?/,
  "medication review must capture what the prescriber or pharmacist confirmed");
assert.match(panel, /Save confirmed information/,
  "the medication review must have an explicit save action");
assert.match(panel, /Choose what they confirmed/,
  "the medication status must never default to active or discontinued during review");
assert.match(panel, /Reported change:/,
  "the review must show what change triggered the question");
assert.match(panel, /not independently verified/,
  "caregiver confirmation must not be presented as independent clinical verification");
assert.match(panel, /postJSON/,
  "medication review must use the authenticated API client");
assert.match(panel, /Recorded:/,
  "medication reports must distinguish record time from event time");
assert.match(panel, /Scheduled for/,
  "scheduled dose times must not be displayed as administration times");
assert.match(capture, /medicationRecordAttributes/,
  "medication capture must support structured instruction details");
assert.match(capture, /Prescribed dose \(optional\)/,
  "medication entry must distinguish prescribed dose from product strength");
assert.doesNotMatch(capture, /Dose or strength \(optional\)/,
  "medication entry must not conflate dose and strength");
assert.match(capture, /medication_id: selected\.medication_id/,
  "Daily Care must retain the selected same-person medication identity");
assert.match(capture, /Dose reported \(optional\)/,
  "administration capture must not conflate prescribed strength with dose given");
assert.match(capture, /prescribed dose:/,
  "current medication choices must label the prescribed dose separately");
assert.match(capture, /strength:/,
  "current medication choices must label product strength separately");
for (const status of ["withheld", "running_low", "out_of_stock", "refill_requested", "pharmacy_unavailable", "possible_side_effect", "treatment_changed", "discontinued", "started", "dose_changed", "instructions_changed"]) {
  assert.match(capture, new RegExp(`<option value="${status}"`),
    `Daily Care must support the medication status ${status}`);
}
for (const field of ["strength", "formulation", "route", "frequency", "schedule", "prescriber", "effective_from", "effective_to", "pharmacy"]) {
  assert.match(capture, new RegExp(field), `medication capture must preserve ${field}`);
}
assert.match(page, /<MedicationContinuityPanel\s*\/>/,
  "the continuity intelligence must be reachable from Care information");

console.log("Medication continuity UI contract verified.");
