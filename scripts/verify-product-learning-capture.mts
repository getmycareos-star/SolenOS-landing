import assert from "node:assert/strict";
import fs from "node:fs";

const client = fs.readFileSync("src/api/client.ts", "utf8");
const feedback = fs.readFileSync("src/components/mvp-workspace/HelpImproveSolenos.tsx", "utf8");
const companionFeedback = fs.readFileSync("src/components/mvp-workspace/UnderstandingFeedbackPrompt.tsx", "utf8");
const dailyCareReview = fs.readFileSync("src/components/workflows/DailyCareQwen.tsx", "utf8");
const dailyUpdate = fs.readFileSync("src/components/workflows/NaturalLanguageDailyUpdate.tsx", "utf8");
const documentReview = fs.readFileSync("src/components/DocumentIntelligenceReview.tsx", "utf8");
const feedbackHistory = fs.readFileSync("src/components/mvp-workspace/ProductLearningHistory.tsx", "utf8");
const settingsPage = fs.readFileSync("src/app/workspace/settings/page.tsx", "utf8");
const taskHelper = fs.readFileSync("src/lib/product-usage-task.ts", "utf8");
const adaptationPolicyHook = fs.readFileSync("src/lib/adaptation-engine/use-adaptation-policy.ts", "utf8");
const appointmentActions = fs.readFileSync("src/components/workflows/AppointmentWorkspace.tsx", "utf8");
const handoffActions = fs.readFileSync("src/components/workflows/CareHandoffSharing.tsx", "utf8");
const companionActions = fs.readFileSync("src/components/workflows/AICompanion.tsx", "utf8");



assert.ok(client.includes("export function recordProductUsageEvent"), "workflow event capture must be exported");
assert.ok(client.includes('normalized.includes("/learning/")'), "learning writes must not recursively emit API-write telemetry");
assert.ok(client.includes("idempotency_key: idempotencyKey"), "usage events must have stable per-event idempotency keys");
assert.ok(client.includes("if (res.status === 204) return null;"), "successful feedback withdrawal must handle an empty 204 response");
assert.ok(client.includes('event_name: successful ? "api_write_succeeded" : "api_write_failed"'), "API outcomes must distinguish success and failure");
assert.ok(client.includes('event_name: eventName'), "explicit workflow events must retain their allowlisted event type");
assert.ok(client.includes("  void fetch(resolveApiUrl(\"/learning/usage-events\""), "telemetry capture must be fire-and-forget");
assert.ok(client.includes("}).catch(() => undefined);"), "telemetry network failure must be swallowed and must not block care actions");
assert.ok(client.includes("): void {"), "workflow telemetry must not expose an awaitable dependency to care actions");
assert.ok(taskHelper.includes("export function beginProductUsageTask"), "shared task helper must emit correlated starts");
assert.ok(taskHelper.includes("export function completeProductUsageTask"), "shared task helper must emit correlated terminal successes");
assert.ok(taskHelper.includes("export function failProductUsageTask"), "shared task helper must emit correlated terminal failures");
assert.ok(taskHelper.includes("started_at_ms: Date.now()"), "task measurement must retain a local start clock");
assert.ok(taskHelper.includes("task_elapsed_ms: elapsed"), "terminal task events must include bounded elapsed time");
assert.ok(taskHelper.includes("Number.isInteger(rawAdaptationVersion)"), "task measurement must normalize only valid numeric adaptation versions");
assert.ok(taskHelper.includes("delete safeProperties.adaptation_version"), "invalid adaptation versions must be omitted rather than sent to the measurement backend");
assert.ok(taskHelper.includes("task.adaptation_version !== undefined"), "adaptation version zero must remain correlated on terminal events");
assert.ok(taskHelper.includes("adaptation_version: adaptationVersion"), "the same adaptation version must be attached to the task start and terminal events");
assert.ok(adaptationPolicyHook.includes("useState<number | null>(null)"), "an unavailable adaptation version must remain unknown, not be fabricated as version zero");
assert.ok(adaptationPolicyHook.includes("setProfileVersion(null)"), "failed adaptation reads must not emit a false version-zero measurement");
assert.ok(taskHelper.includes("30 * 60 * 1000"), "elapsed-time outliers beyond thirty minutes must be excluded");

assert.ok(taskHelper.includes("return [400, 403, 404, 409, 422].includes(status)"), "ambiguous network failures must not be counted as confirmed failed tasks");
assert.ok(!taskHelper.includes("care_text") && !taskHelper.includes("document_name") && !taskHelper.includes("record_id"), "task telemetry helper must not capture care content or record identifiers");
for (const [source, label, actions] of [
  [appointmentActions, "appointment", ["save_appointment_note", "update_lifecycle", "review_outcome_proposal", "prepare_outcome_review", "link_document"]],
  [handoffActions, "handoff", ["prepare_draft", "save_draft_revision", "share_reviewed_family_handoff", "revoke_shared_handoff", "accept_incoming_handoff"]],
  [companionActions, "Companion", ["send_message", "create_care_report", "review_care_update", "correct_care_update"]],
] as const) {
  assert.ok(source.includes('beginProductUsageTask("' + (label === "appointment" ? "appointments" : label === "handoff" ? "handoffs" : "companion") + '"'), label + " actions must record task starts");
  assert.ok(source.includes("completeProductUsageTask(measuredTask)"), label + " actions must record task completion");
  assert.ok(source.includes("failProductUsageTask(measuredTask, \"server_rejected\")"), label + " actions must record definitive task failures");
  assert.ok(source.includes("useCaregiverAdaptationPolicy"), label + " must capture the active adaptation version");
  assert.ok(source.includes("...usageVersionProperties"), label + " task starts must carry the active adaptation version");
  for (const action of actions) assert.ok(source.includes('action: "' + action + '"'), label + " must instrument " + action);
}


assert.ok(dailyUpdate.includes('recordProductUsageEvent("workflow_started", "daily_care"'), "natural-language updates must record task starts");
assert.ok(dailyUpdate.includes('recordProductUsageEvent("workflow_completed", "daily_care"'), "successful natural-language updates must close the same task instance");
assert.ok(dailyUpdate.includes('recordProductUsageEvent("save_failed", "daily_care"'), "unqueueable failed saves must be measured against the task instance");
assert.ok(dailyUpdate.includes("if (definitiveServerRejection && measuredTaskInstance.current)"), "ambiguous network and offline-pending writes must not be counted as failed tasks");
assert.ok(dailyUpdate.includes("status === 400 || status === 403 || status === 404 || status === 409 || status === 422"), "only definitive server rejections must count as failed saves");
assert.ok(dailyUpdate.includes("task_instance_id: measuredTaskInstance.current"), "task outcomes must retain the task-instance correlation key");
assert.ok(dailyUpdate.includes("measuredTaskAdaptationVersion.current !== null"), "Daily Care must preserve the version captured at task start and omit it when unknown");
assert.ok(!dailyUpdate.includes("measuredTaskAdaptationVersion.current ?? adaptationVersion"), "Daily Care must not backfill a task's version after it started");
assert.ok(dailyUpdate.includes("...measuredTaskElapsedProperty()"), "Daily Care task terminals must include bounded elapsed time");
assert.ok(dailyUpdate.includes("previously offline-queued update is complete only after the"), "offline task completion must be tied to durable queue delivery");
const documentWorkspace = fs.readFileSync("src/app/workspace/documents/page.tsx", "utf8");
assert.ok(documentWorkspace.includes('recordProductUsageEvent("workflow_started", "documents"'), "each document upload must record a correlated start");
assert.ok(documentWorkspace.includes('recordProductUsageEvent("workflow_completed", "documents"'), "persisted document uploads must close their task instance");
assert.ok(documentWorkspace.includes('recordProductUsageEvent("save_failed", "documents"'), "failed document uploads must be measurable");
assert.ok(documentWorkspace.includes("task_instance_id: page.ingestionKey"), "document upload outcomes must use the ingestion key as their task instance");
assert.ok(documentWorkspace.includes("...usageVersionProperties"), "document upload tasks must carry the active adaptation version");
assert.ok(documentWorkspace.includes("useCaregiverAdaptationPolicy"), "document task measurement must read the active adaptation version");
assert.ok(documentWorkspace.includes("...taskElapsedProperty()"), "document upload terminals must include bounded elapsed time");
assert.ok(documentWorkspace.includes("if (definitiveServerRejection)"), "ambiguous document upload failures must not be counted as confirmed task failures");



assert.ok(feedback.includes('postJSON("/learning/feedback"'), "global caregiver feedback must use the governed learning API");
assert.ok(feedback.includes("data_improvement_consent !== true"), "global feedback must verify explicit opt-in");
assert.ok(!feedback.includes("window.location.pathname"), "feedback must not send arbitrary route strings");
assert.ok(companionFeedback.includes('postJSON("/learning/feedback"'), "Companion feedback must use the governed learning API");
assert.ok(companionFeedback.includes("data_improvement_consent !== true"), "Companion feedback must verify explicit opt-in");
assert.ok(!companionFeedback.includes("raw_input_excerpt:"), "Companion feedback must not attach raw care text");
assert.ok(!companionFeedback.includes("situation_id:"), "Companion feedback must not attach situation identifiers");
assert.ok(!companionFeedback.includes("care_key:"), "Companion feedback must not attach care-record keys");

const workflows = [
  ["src/app/workspace/daily-care/page.tsx", '"workflow_started", "daily_care"'],
  ["src/app/workspace/documents/page.tsx", '"workflow_started", "documents"'],
  ["src/app/workspace/companion/page.tsx", '"workflow_started", "companion"'],
  ["src/app/workspace/appointments/page.tsx", '"workflow_started", "appointments"'],
  ["src/app/workspace/handoffs/page.tsx", '"workflow_started", "handoffs"'],
];
for (const [file, expected] of workflows) {
  const source = fs.readFileSync(file, "utf8");
  assert.ok(source.includes("recordProductUsageEvent"), file + " must record workflow entry");
  assert.ok(source.includes(expected), file + " must use its correct workflow key");
}


assert.ok(dailyCareReview.includes("ai_suggestion_accepted") && dailyCareReview.includes("ai_suggestion_corrected") && dailyCareReview.includes("ai_suggestion_rejected"), "Daily Care proposal decisions must feed the learning taxonomy");
assert.ok(documentReview.includes("document_review_corrected") && documentReview.includes("ai_suggestion_accepted") && documentReview.includes("ai_suggestion_rejected"), "document review decisions must feed the learning taxonomy");
assert.ok(dailyCareReview.includes("retrieval_empty"), "empty care-history retrieval must be measurable without storing the question");
assert.ok(client.includes("correction_kind") || dailyCareReview.includes("correction_kind"), "correction learning must be classified without transmitting corrected content");


assert.ok(feedbackHistory.includes('getJSON("/learning/feedback")'), "caregivers must be able to review their own submitted feedback");
assert.ok(feedbackHistory.includes('deleteJSON("/learning/feedback/"'), "caregivers must be able to withdraw an individual feedback item");
assert.ok(settingsPage.includes("ProductLearningHistory"), "feedback history must be accessible from Settings");

console.log("product learning capture: consent, minimization, idempotency and core workflow coverage verified");
