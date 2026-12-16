import fs from "node:fs";

import {

  assertFeedbackSchemaBoundary,

  assertInteractionSchemaBoundary,

  assertUserSchemaBoundary,

  TELEMETRY_ALLOWED_TABLES,

  TELEMETRY_DRIFT_PREVENTION_RULE,

  TELEMETRY_EVENT_MODEL,

  TELEMETRY_FORBIDDEN_IN_API,

  TELEMETRY_ONE_LINE_TRUTH,

  TELEMETRY_POSTGRES_ROLE,

  TELEMETRY_USER_FORBIDDEN_FIELDS,

  getMemoryTelemetryStore,

  resetMemoryTelemetryStore,

  TelemetryFeedbackSubmitSchema,

  TelemetryInteractionInsertSchema,

} from "../src/lib/telemetry-persistence";

import { VERIFY_VALID_SOLENOS } from "./fixtures/solenos-valid";



console.log("=== Telemetry Persistence — Relief Validation Storage ===\n");



const migration = fs.readFileSync("db/migrations/001_telemetry_schema.sql", "utf-8");
const telemetryServer = fs.readFileSync("src/lib/telemetry-persistence/server.ts", "utf-8");
if (telemetryServer.includes('import { setFeedbackContainmentFromFeedback } from "./feedback-containment"')) {
  throw new Error("production telemetry must not statically load the legacy filesystem feedback store");
}
if (!telemetryServer.includes('process.env.NODE_ENV !== "production"')) {
  throw new Error("legacy feedback containment must remain development/test-only");
}


const reliefMigration = fs.readFileSync("db/migrations/002_relief_validation.sql", "utf-8");
const evidenceMigration = fs.readFileSync("db/migrations/005_postgres_evidence_contract.sql", "utf-8");
const careContextMigration = fs.readFileSync("db/migrations/006_care_context_state.sql", "utf-8");
const depletionMigration = fs.readFileSync("db/migrations/007_caregiver_depletion_signals.sql", "utf-8");
const allMigrationSql = [migration, reliefMigration, evidenceMigration, careContextMigration, depletionMigration].join("\n");

for (const forbidden of TELEMETRY_USER_FORBIDDEN_FIELDS) {

  if (new RegExp(`\\b${forbidden}\\b`, "i").test(migration)) {

    throw new Error(`migration must not define forbidden user field: ${forbidden}`);

  }

}

for (const table of TELEMETRY_ALLOWED_TABLES) {

  if (!allMigrationSql.includes(`CREATE TABLE IF NOT EXISTS ${table}`)) {

    throw new Error(`migration must define telemetry table: ${table}`);

  }

}

if (!reliefMigration.includes("relief_outcome") || !reliefMigration.includes("requery_detected")) {

  throw new Error("relief validation migration must define interaction-bound relief fields");

}

if (!careContextMigration.includes("care_context_state")) {

  throw new Error("care context migration must define interactions.care_context_state");

}

if (!depletionMigration.includes("caregiver_depletion_state")) {

  throw new Error("depletion migration must define interactions.caregiver_depletion_state");

}

console.log("✓ strict postgres schema — evidence ledger tables only");



assertUserSchemaBoundary([
  "id",
  "created_at",
  "last_seen_at",
  "total_sessions",
  "auth_enabled",
  "email",
  "password_hash",
  "trust_score",
]);

assertInteractionSchemaBoundary([

  "user_id",

  "input_raw",

  "output_structured",

  "risk_level",

  "latency_ms",

  "structure_valid",

  "semantic_valid",

  "input_category",

  "relief_outcome",

  "requery_detected",

  "helpful_feedback",

  "relief_signal",

  "helpful_yes_no",

  "reduced_confusion_yes_no",

  "care_context_state",

  "caregiver_depletion_state",

  "is_single_caregiver",

  "environmental_dependency_flag",

]);

assertFeedbackSchemaBoundary(["interaction_id", "helpful_yes_no", "reduced_confusion_yes_no"]);

console.log("✓ schema boundary rejects drift columns");



resetMemoryTelemetryStore();

const store = getMemoryTelemetryStore();

const { user_id } = await store.ensureUser();

const output = VERIFY_VALID_SOLENOS;

const event = TelemetryInteractionInsertSchema.parse({

  user_id,

  input_raw: "Mom missed her evening medication.",

  output_structured: output,

  risk_level: output.risk_level,

  latency_ms: 1200,

  structure_valid: true,

  semantic_valid: true,

  input_category: "medication",

  relief_outcome: "none",

  requery_detected: false,

  helpful_feedback: null,

  care_context_state: "uncertain",

  caregiver_depletion_state: "normal",

  is_single_caregiver: false,

  environmental_dependency_flag: "none",

});

const recorded = await store.recordReliefEvent(event);

if (!recorded.interaction_id) {

  throw new Error("relief event must return interaction_id");

}

console.log("✓ relief validation event recorded");



const feedback = TelemetryFeedbackSubmitSchema.parse({

  interaction_id: recorded.interaction_id,

  helpful_yes_no: true,

  reduced_confusion_yes_no: true,

});

await store.recordFeedback(feedback);

TelemetryFeedbackSubmitSchema.parse({
  interaction_id: recorded.interaction_id,
  helpful_yes_no: true,
  reduced_confusion_yes_no: false,
  care_key: "cg_telemetry_containment",
});

console.log("✓ feedback schema accepts optional care_key for load/containment");



const interaction = store.peekInteractions()[0];

if (interaction?.helpful_feedback !== true) {

  throw new Error("helpful feedback must bind to interaction record");

}

if (interaction?.relief_outcome !== "high") {

  throw new Error(`positive feedback must classify high relief, got ${interaction?.relief_outcome}`);

}

console.log("✓ interaction-bound feedback updates relief_outcome");



const analyzeRoute = fs.readFileSync("src/app/api/analyze/route.ts", "utf-8");

const feedbackRoute = fs.readFileSync("src/app/api/feedback/route.ts", "utf-8");

if (!analyzeRoute.includes("recordReliefMeasurementEvent")) {

  throw new Error("/api/analyze must record relief validation events");

}

if (!feedbackRoute.includes("TelemetryFeedbackSubmitSchema")) {

  throw new Error("/api/feedback must use telemetry feedback schema");

}

for (const forbidden of TELEMETRY_FORBIDDEN_IN_API) {

  if (feedbackRoute.toLowerCase().includes(forbidden.toLowerCase())) {

    throw new Error(`/api/feedback contains forbidden telemetry drift pattern: ${forbidden}`);

  }

}

const companionSource = fs.readFileSync("src/components/workflows/AICompanion.tsx", "utf-8");
if (!companionSource.includes('recordProductUsageEvent("history_reexplained", "companion"')) {
  throw new Error("Companion must record an explicit caregiver-reported history re-explanation");
}
if (!companionSource.includes("const responseStartedAt = Date.now()")
  || !companionSource.includes("response_latency_ms: Math.max(0, Date.now() - responseStartedAt)")) {
  throw new Error("Historical context reuse must record bounded request-to-response latency without retaining caregiver text");
}
if (!companionSource.includes("caregiverReexplainedHistory")) {
  throw new Error("history re-explanation telemetry must require an explicit caregiver phrase");
}
const historyEventStart = companionSource.indexOf('recordProductUsageEvent("history_reexplained", "companion"');
const historyEventEnd = companionSource.indexOf(");", historyEventStart);
const historyEventSource = companionSource.slice(historyEventStart, historyEventEnd);
if (historyEventSource.includes("submittedText") || historyEventSource.includes("source_text") || historyEventSource.includes("content_hash")) {
  throw new Error("history re-explanation telemetry must not transmit care text or content fingerprints");
}
const reuseEventStart = companionSource.indexOf('matchedReferences.size > 0 ? "context_reuse_succeeded" : "context_reuse_failed"');
if (reuseEventStart < 0 || !companionSource.includes("matched_source_count: Math.min(matchedReferences.size, 50)")) {
  throw new Error("Companion must measure evidence-backed historical context reuse");
}
const reuseEventEnd = companionSource.indexOf(");", reuseEventStart);
const reuseEventSource = companionSource.slice(reuseEventStart, reuseEventEnd);
if (reuseEventSource.includes("submittedText") || reuseEventSource.includes("source_text") || reuseEventSource.includes("content_hash")) {
  throw new Error("context reuse telemetry must not transmit care text or content fingerprints");
}
if (!companionSource.includes('recordProductUsageEvent("unnecessary_clarification", "companion"')
  || !companionSource.includes('recordProductUsageEvent("manual_reconciliation_required", "companion"')) {
  throw new Error("Companion must capture explicit caregiver reports of repeated clarification and manual reconciliation");
}
if (!companionSource.includes('recordProductUsageEvent("repeated_information_requested", "companion"')
  || !companionSource.includes("same_question_repeated_after_incomplete_retrieval")
  || !companionSource.includes("same_conversation_and_incomplete_prior_retrieval")
  || !companionSource.includes("retrieval_scan_complete === false")) {
  throw new Error("Repeated historical questions must be measured only after an explicitly incomplete prior retrieval");
}
const dailyUpdateSource = fs.readFileSync("src/components/workflows/NaturalLanguageDailyUpdate.tsx", "utf-8");
if (!dailyUpdateSource.includes('recordProductUsageEvent("duplicate_entry_candidate", "daily_care"')) {
  throw new Error("Daily Care must emit a coarse duplicate-entry candidate when previously saved text is re-entered");
}
if (!dailyUpdateSource.includes('detection_scope: "same_component_session"')) {
  throw new Error("duplicate-entry evidence must state its limited same-component-session detection scope");
}
if (!dailyUpdateSource.includes("lastSuccessfullySavedReport")) {
  throw new Error("duplicate-entry detection must compare only against a prior successful save");
}
if (!dailyUpdateSource.includes("onSynced: (endpoint, payload) =>")) {
  throw new Error("offline Daily Care synchronization must report the exact server-acknowledged queued payload to the local duplicate-entry comparison");
}
if (!dailyUpdateSource.includes('capture_idempotency_key !== pendingQueueIdempotencyKey.current')) {
  throw new Error("offline duplicate-entry comparison must match the exact pending idempotency key, not an unrelated queued write");
}
if (!dailyUpdateSource.includes('lastSuccessfullySavedReport.current = notes.trim().replace(/\\s+/g, " ").toLocaleLowerCase()')) {
  throw new Error("offline duplicate-entry comparison must update only after the matching queued write receives a server receipt");
}
const duplicateEventStart = dailyUpdateSource.indexOf('recordProductUsageEvent("duplicate_entry_candidate", "daily_care"');
const duplicateEventEnd = dailyUpdateSource.indexOf(");", duplicateEventStart);
const duplicateEventSource = dailyUpdateSource.slice(duplicateEventStart, duplicateEventEnd);
if (duplicateEventSource.includes("report:") || duplicateEventSource.includes("source_text") || duplicateEventSource.includes("content_hash")) {
  throw new Error("duplicate-entry telemetry must not transmit care text or content fingerprints");
}
const quickCheckInSource = fs.readFileSync("src/components/workflows/QuickDailyCheckIn.tsx", "utf-8");
if (!quickCheckInSource.includes('beginProductUsageTask("daily_care", "quick_daily_checkin"')
  || !quickCheckInSource.includes("completeProductUsageTask")
  || !quickCheckInSource.includes("failProductUsageTask")) {
  throw new Error("Quick check-in must measure task start, confirmed completion and definitive save rejection");
}
if (!quickCheckInSource.includes("response.success !== true")
  || !quickCheckInSource.includes("response.id === undefined")) {
  throw new Error("Quick check-in must require an explicit persisted-save receipt before showing success");
}
if (!quickCheckInSource.includes('recordProductUsageEvent("workflow_abandoned", "daily_care"')) {
  throw new Error("Explicitly discarded pending check-ins must be measured as abandoned");
}
const serverSource = fs.readFileSync("src/lib/telemetry-persistence/server.ts", "utf-8");
const validationUi = fs.readFileSync("src/components/HumanValidationLoop.tsx", "utf-8");

if (!serverSource.includes("setFeedbackContainmentFromFeedback")) {
  throw new Error("recordReliefFeedback must set feedback containment when care_key present");
}

if (!validationUi.includes("care_key")) {
  throw new Error("validation loop must pass optional care_key for load/containment");
}

for (const forbidden of ["dashboard", "engagement score", "feedback score", "trust score"]) {
  if (validationUi.toLowerCase().includes(forbidden.toLowerCase())) {
    throw new Error(`validation UI must not expose telemetry product surface: ${forbidden}`);
  }
}

console.log("✓ feedback API + validation UI — telemetry non-blocking; load/containment only");



console.log(`\n✓ ${TELEMETRY_POSTGRES_ROLE}`);

console.log(`✓ ${TELEMETRY_EVENT_MODEL}`);

console.log(`✓ ${TELEMETRY_DRIFT_PREVENTION_RULE}`);

console.log(`✓ ${TELEMETRY_ONE_LINE_TRUTH}`);


