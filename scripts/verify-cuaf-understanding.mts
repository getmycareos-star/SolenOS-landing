import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const companion = readFileSync("src/components/workflows/AICompanion.tsx", "utf8");
const documents = readFileSync("src/components/DocumentIntelligenceReview.tsx", "utf8");
const appointments = readFileSync("src/components/workflows/AppointmentWorkspace.tsx", "utf8");
const clarification = readFileSync("src/components/ClarificationWorkflowPanel.tsx", "utf8");
const dailyCaptureReview = readFileSync("src/components/workflows/CaptureAnalysisReview.tsx", "utf8");
const structuredDailyCapture = readFileSync("src/components/workflows/StructuredDailyCapture.tsx", "utf8");
const dailyCareQwen = readFileSync("src/components/workflows/DailyCareQwen.tsx", "utf8");
const personVoice = readFileSync("src/components/mvp-workspace/PersonVoicePanel.tsx", "utf8");

assert.match(companion, /postJSON\('\/cuaf\/interactions'/,
  "Companion must create a persisted CUAF interaction before proposing a care report");
assert.match(companion, /\/cuaf\/interactions\/.*\/confirm/,
  "Companion must obtain explicit understanding confirmation");
assert.match(companion, /cuaf_interaction_id:\s*interactionId/,
  "the exact confirmed interaction must be bound to the care-report proposal");
assert.match(companion, /understood_confirmed/,
  "Companion must verify the server-confirmed understanding state");
assert.match(companion, /context\?\.potential_conflicts/,
  "Companion must surface potentially conflicting LCR context before approval");
assert.match(companion, /context\?\.status === 'retrieved_complete'/,
  "Companion must distinguish a completed context retrieval from a failed or partial retrieval");
assert.match(companion, /What SolenOS understood/,
  "Companion must show the model's proposed interpretation for caregiver review");
assert.match(companion, /correctCareReportUnderstanding/,
  "uncertain or ambiguous interpretations must have a caregiver correction path");
assert.match(companion, /subject_confirmed:\s*true/,
  "Companion must explicitly confirm the care-record subject");
assert.match(companion, /will not turn it into a diagnosis or treat it as independently verified/,
  "the understanding preview must state its interpretation limits");
assert.match(companion, /Nothing has been added to your Care Record/,
  "failed or ambiguous requests must not claim a Care Record write");
assert.match(companion, /Yes, that is the right person and interpretation/,
  "caregivers must explicitly confirm understanding before creating the proposal");
assert.match(companion, /reviewCareUpdate/,
  "the separate proposal review/approval gate must remain available");

assert.match(documents, /I reviewed the extracted wording and source quotation/,
  "document extraction must have a separate understanding acknowledgement");
assert.match(documents, /understanding_confirmed:\s*decision !== "reject"/,
  "document review must send the server-verifiable understanding decision");
assert.match(documents, /understandingConfirmed\[key\] !== true/,
  "document acceptance and correction must remain disabled until understanding is confirmed");

assert.match(appointments, /I reviewed the appointment source wording/,
  "appointment outcome review must have a separate understanding acknowledgement");
assert.match(appointments, /understanding_confirmed:\s*decision !== 'reject'/,
  "appointment review must send the understanding decision to the backend");
assert.match(appointments, /understandingConfirmedByProposal\[item.id\] !== true/,
  "appointment acceptance and correction must remain disabled until understanding is confirmed");

assert.match(clarification, /I reviewed this answer and understand it will be saved as a reported statement/,
  "clarification answers must have a separate understanding acknowledgement");
assert.match(clarification, /understanding_confirmed:\s*decision === "accepted"/,
  "clarification review must send the understanding decision to the backend");
assert.match(clarification, /!understandingConfirmed/,
  "clarification acceptance must remain blocked until understanding is confirmed");

assert.match(dailyCaptureReview, /I reviewed the extracted wording and original quotation/,
  "Daily Care candidate review must have a separate understanding acknowledgement");
assert.match(dailyCaptureReview, /understanding_confirmed:/,
  "Daily Care candidate review must send the acknowledgement to the backend");
assert.match(structuredDailyCapture, /understanding_confirmed:/,
  "The primary Daily Care capture flow must send the understanding acknowledgement");
assert.match(structuredDailyCapture, /understandingConfirmedByCandidate\[index\] !== true/,
  "Daily Care candidate acceptance must be blocked until understanding is confirmed");

assert.match(dailyCareQwen, /I reviewed the suggested interpretation and its source records/,
  "Daily Care intelligence proposals must have a separate understanding acknowledgement");
assert.match(dailyCareQwen, /understanding_confirmed:/,
  "Daily Care intelligence review must send the acknowledgement to the backend");
assert.match(dailyCareQwen, /understandingConfirmedByProposal\[index\] !== true/,
  "Daily Care intelligence acceptance must be blocked until understanding is confirmed");

assert.match(personVoice, /understanding_confirmed: correctionUnderstandingConfirmed/,
  "Person's Voice corrections must send a separate understanding acknowledgement");
assert.match(personVoice, /I reviewed the original and corrected wording/,
  "Person's Voice corrections must show the exact correction acknowledgement");
assert.match(personVoice, /correcting && !correctionUnderstandingConfirmed/,
  "Person's Voice correction submission must be blocked until acknowledged");

console.log("CUAF_UNDERSTANDING_AND_APPROVAL_GATES_VERIFIED");
