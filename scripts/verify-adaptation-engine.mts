import assert from "node:assert/strict";
import fs from "node:fs";
import { buildAdaptationPolicy, mayDeferAdaptationItem } from "../src/lib/adaptation-engine";

const now = Date.parse("2026-12-06T12:00:00.000Z");
assert.equal(buildAdaptationPolicy({ now }).level, "standard");
const limited = buildAdaptationPolicy({ now, signals: [{
  kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
  source: "caregiver_report", data: { capacity: "limited" },
}] });
assert.equal(limited.level, "simplified");
assert.equal(limited.maxNonCriticalActions, 2);

const explicitExhaustion = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report", data: { capacity: "unknown", emotional_exhaustion: "severe" },
  }],
});
assert.equal(explicitExhaustion.level, "minimal",
  "an explicit severe exhaustion report may reduce nonessential interaction load");

const normalTimeButSevereExhaustion = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report", data: { capacity: "normal", emotional_exhaustion: "severe" },
  }],
});
assert.equal(normalTimeButSevereExhaustion.level, "minimal",
  "normal available time must not mask a separately reported severe exhaustion concern");


const explicitLowConfidence = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report", data: { capacity: "unknown", care_confidence: "uncertain" },
  }],
});
assert.equal(explicitLowConfidence.level, "simplified",
  "explicit caregiver uncertainty may simplify nonessential education and workflows");

assert.equal(explicitLowConfidence.deferNonUrgentEducation, false,
  "reported care-confidence gaps must keep targeted education available");
const needsConditionExplanation = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report", data: { capacity: "unknown", condition_understanding: "needs_explanation" },
  }],
});
assert.equal(needsConditionExplanation.level, "simplified",
  "a knowledge gap must not be escalated to the most restrictive capacity level");
const correctionAwareAssessment = buildAdaptationPolicy({
  now,
  caregiverCapacityAssessment: {
    dimensions: {
      emotional_exhaustion: { status: "reported", latest_value: "severe", occurred_at: "2026-12-05T12:00:00.000Z" },
      available_time: { status: "reported", latest_value: "available", occurred_at: "2026-12-05T12:00:00.000Z" },
    },
  },
});
assert.equal(correctionAwareAssessment.level, "minimal",
  "the backend's correction-aware assessment must drive caregiver adaptation");
const conditionUnderstandingAssessment = buildAdaptationPolicy({
  now,
  caregiverCapacityAssessment: {
    dimensions: {
      condition_understanding: { status: "reported", latest_value: "needs_explanation", occurred_at: "2026-12-05T12:00:00.000Z" },
    },
  },
});
assert.equal(conditionUnderstandingAssessment.level, "simplified");
assert.equal(conditionUnderstandingAssessment.deferNonUrgentEducation, false,
  "the backend assessment must keep requested condition education available");



assert.equal(needsConditionExplanation.deferNonUrgentEducation, false,
  "a caregiver asking for condition explanation must not have that education deferred");



const inferredCapacity = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
    source: "product_observation", data: { capacity: "very_limited" },
  }],
});
assert.equal(inferredCapacity.level, "standard",
  "product observation must never be treated as caregiver-reported capacity");

const lowBurden = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "burden_source_reported",
    occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report",
    data: { source: "appointments", intensity: "low" },
  }],
});
assert.equal(lowBurden.level, "standard", "low-intensity burden should not reduce the experience by itself");

const unknownBurden = buildAdaptationPolicy({
  now,
  signals: [{
    kind: "burden_source_reported",
    occurredAt: "2026-12-05T12:00:00.000Z",
    source: "caregiver_report",
    data: { source: "other", intensity: "unknown" },
  }],
});
assert.equal(unknownBurden.level, "standard", "unknown burden intensity must not be treated as high burden");
const minimal = buildAdaptationPolicy({ now, signals: [{
  kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
  source: "caregiver_report", data: { capacity: "very_limited" },
}] });
assert.equal(minimal.level, "minimal");
assert.equal(minimal.maxNonCriticalActions, 1);
const expired = buildAdaptationPolicy({ now, signals: [{
  kind: "capacity_check_in", occurredAt: "2026-11-01T12:00:00.000Z",
  source: "caregiver_report", data: { capacity: "very_limited" },
}] });
assert.equal(expired.level, "standard");
const recovery = buildAdaptationPolicy({ now, signals: [{
  kind: "recovery_reported", occurredAt: "2026-12-05T12:00:00.000Z",
  source: "caregiver_report", data: { capacity: "normal" },
}] });
assert.equal(recovery.level, "standard");

const unknownRecoveryDoesNotClearBurden = buildAdaptationPolicy({
  now,
  signals: [
    {
      kind: "burden_source_reported",
      occurredAt: "2026-12-01T12:00:00.000Z",
      source: "caregiver_report",
      data: { source: "night_supervision", intensity: "high" },
    },
    {
      kind: "recovery_reported",
      occurredAt: "2026-12-05T12:00:00.000Z",
      source: "caregiver_report",
      data: { capacity: "unknown" },
    },
  ],
});
assert.equal(unknownRecoveryDoesNotClearBurden.level, "simplified",
  "an unknown recovery report must not clear an earlier burden report");

const burdenThenRecovery = buildAdaptationPolicy({
  now,
  signals: [
    {
      kind: "burden_source_reported",
      occurredAt: "2026-12-01T12:00:00.000Z",
      source: "caregiver_report",
      data: { source: "night_supervision", intensity: "high" },
    },
    {
      kind: "capacity_check_in",
      occurredAt: "2026-12-05T12:00:00.000Z",
      source: "caregiver_report",
      data: { capacity: "normal" },
    },
  ],
});
assert.equal(burdenThenRecovery.level, "standard", "a later capacity report must supersede an older burden report");

const burdenThenUnknown = buildAdaptationPolicy({
  now,
  signals: [
    {
      kind: "burden_source_reported",
      occurredAt: "2026-12-01T12:00:00.000Z",
      source: "caregiver_report",
      data: { source: "night_supervision", intensity: "high" },
    },
    {
      kind: "capacity_check_in",
      occurredAt: "2026-12-05T12:00:00.000Z",
      source: "caregiver_report",
      data: { capacity: "unknown" },
    },
  ],
});
assert.equal(burdenThenUnknown.level, "simplified",
  "choosing not to report current capacity must not be treated as recovery");

const recoveryThenUnknown = buildAdaptationPolicy({
  now,
  signals: [
    {
      kind: "burden_source_reported",
      occurredAt: "2026-12-01T12:00:00.000Z",
      source: "caregiver_report",
      data: { source: "night_supervision", intensity: "high" },
    },
    {
      kind: "capacity_check_in",
      occurredAt: "2026-12-03T12:00:00.000Z",
      source: "caregiver_report",
      data: { capacity: "normal" },
    },
    {
      kind: "capacity_check_in",
      occurredAt: "2026-12-05T12:00:00.000Z",
      source: "caregiver_report",
      data: { capacity: "unknown" },
    },
  ],
});
assert.equal(recoveryThenUnknown.level, "standard",
  "a later unknown answer must not reactivate a burden report already cleared by recovery");
assert.equal(mayDeferAdaptationItem({ priority: "normal" }), true);
assert.equal(mayDeferAdaptationItem({ priority: "critical" }), false);
assert.equal(mayDeferAdaptationItem({ priority: "high" }), false);
assert.equal(mayDeferAdaptationItem({ priority: "unknown" }), false, "unknown priority must fail safe");
assert.equal(mayDeferAdaptationItem({ priority: "normal", safetyCritical: true }), false);

const followUpsSource = fs.readFileSync("src/app/workspace/open-loops/page.tsx", "utf8");
assert(followUpsSource.includes("visibleImportantToAddress = reduceNonUrgentSurface"),
  "follow-up page applies adaptation only to non-urgent items");
assert(followUpsSource.includes("categorized.needsAttentionNow.map"),
  "all matters marked for attention now remain visible");
assert(followUpsSource.includes("categorized.needsClarification.map"),
  "unclear or conflicting matters remain visible");
assert(followUpsSource.includes("deferredImportantToAddress.map"),
  "deferred important matters remain accessible");
assert(followUpsSource.includes("Show {categorized.monitored.length} monitored matters"),
  "monitored matters can be expanded rather than discarded");

const adaptationCardSource = fs.readFileSync("src/components/mvp-workspace/CaregiverAdaptationCard.tsx", "utf8");
assert(adaptationCardSource.includes("How has your sleep been?"),
  "sleep context is optional and caregiver-reported");
assert(adaptationCardSource.includes("How much help is available from other people?"),
  "support availability is optional and caregiver-reported");

assert(adaptationCardSource.includes("Confirm my availability for 7 days"),
  "family availability requires an explicit, expiring caregiver confirmation");
assert(adaptationCardSource.includes("withdrawFamilyAvailability"),
  "caregivers can withdraw their own availability reports");
assert(adaptationCardSource.includes("recordWorkflowDurationBaseline"),
  "task duration baselines are caregiver-entered rather than inferred");
assert(adaptationCardSource.includes("Save effort check-in"),
  "longitudinal effort evidence is caregiver-reported");

assert(adaptationCardSource.includes("How emotionally exhausted have you felt?"),
  "emotional exhaustion is voluntarily self-reported");
assert(adaptationCardSource.includes("How confident do you feel handling the care responsibilities?"),
  "care confidence is explicitly self-reported");
assert(adaptationCardSource.includes("Would some time away from caregiving or extra help be useful?"),
  "respite need is explicitly self-reported");
assert(adaptationCardSource.includes("Correct latest check-in using selected answers"),
  "caregivers can append a correction to their own report");
assert(adaptationCardSource.includes("Withdraw latest check-in"),
  "caregivers can withdraw their own report from active assessment");
assert(adaptationCardSource.includes("target_event_id: capacityReportRootId"),
  "withdrawal removes the complete report correction chain, not just the latest patch");

assert(adaptationCardSource.includes('preferred_check_in: checkInFrequency'),
  "caregiver check-in frequency preference is persisted");
assert(adaptationCardSource.includes('<option value="never">Don\'t ask me</option>'),
  "caregivers can opt out of wellbeing prompts");
assert(adaptationCardSource.includes("will not send notifications or monitor your activity"),
  "check-ins remain in-app and never rely on activity surveillance");
assert(adaptationCardSource.includes("Not now"),
  "caregivers can dismiss an optional check-in prompt");
assert(adaptationCardSource.includes("shouldOfferCheckIn"),
  "check-in offers are gated by the caregiver's selected cadence");
assert(adaptationCardSource.includes('checkInFrequency === "weekly"'),
  "weekly prompts require explicit caregiver preference");
assert(adaptationCardSource.includes('checkInFrequency === "when_needed" && capacityPressureReported'),
  "when-needed prompts require a caregiver-reported capacity pressure state");


assert(adaptationCardSource.includes("What SolenOS understood from your answers"),
  "caregivers can review the plain-language interpretation of their own reports");
assert(adaptationCardSource.includes("current summary couldn't be refreshed yet"),
  "successful writes are not falsely reported as failed when a follow-up read is unavailable");
assert(adaptationCardSource.includes("You can correct or withdraw your latest check-in below."),
  "caregivers are given a direct correction and withdrawal path");
assert(adaptationCardSource.includes("No assumptions have been made."),
  "missing wellbeing evidence is not treated as recovery");
assert(adaptationCardSource.includes("not app activity or psychological monitoring"),
  "the wellbeing UI discloses its non-surveillance evidence boundary");


const naturalLanguageUpdateSource = fs.readFileSync("src/components/workflows/NaturalLanguageDailyUpdate.tsx", "utf8");
assert(naturalLanguageUpdateSource.includes('recordProductUsageEvent("workflow_started", "daily_care"'),
  "Daily Care task timing starts when the caregiver begins an update");
assert(naturalLanguageUpdateSource.includes('recordProductUsageEvent("workflow_completed", "daily_care"'),
  "Daily Care task timing completes only after a confirmed save");
assert(naturalLanguageUpdateSource.includes("adaptation_version: measuredTaskAdaptationVersion.current"),
  "task timing is attributed to the adaptation version active at task start");

const documentReviewSource = fs.readFileSync("src/components/DocumentIntelligenceReview.tsx", "utf8");
assert(documentReviewSource.includes("See which pages need attention"),
  "optional document page diagnostics are collapsed by default");
assert(documentReviewSource.includes("documentExtractionIsComplete(analysis)"),
  "document extraction completeness remains a prerequisite for evidence review");

const adaptationHookSource = fs.readFileSync("src/lib/adaptation-engine/use-adaptation-policy.ts", "utf8");
assert(adaptationHookSource.includes("loadCaregiverCapacityAssessment()"),
  "workspace adaptation consumes the correction-aware backend assessment");
assert(adaptationHookSource.includes("capacityAssessment === null"),
  "raw capacity events are not reused when correction-aware assessment is unavailable");
assert(adaptationHookSource.includes("caregiverCapacityAssessment: capacityAssessment"),
  "the backend assessment drives the shared adaptation policy");

const dailyCareSource = fs.readFileSync("src/app/workspace/daily-care/page.tsx", "utf8");
assert(dailyCareSource.includes("useCaregiverAdaptationPolicy"),
  "Daily Care may retain adaptation version for task telemetry");
assert(dailyCareSource.includes("const visibleCaptureOptions = captureOptions"),
  "the explicitly selected quick-update task keeps all capture methods available");
assert(!dailyCareSource.includes("policy.maxNonCriticalActions") && !dailyCareSource.includes("policy.suppressNonEssentialPrompts"),
  "capacity adaptation must not hide quick-update controls");

console.log("Adaptation Engine policy and workflow integration checks passed.");

const caregiverCapacityPersistence = fs.readFileSync("src/lib/adaptation-engine/persistence.ts", "utf8");
const caregiverAdaptationCard = fs.readFileSync("src/components/mvp-workspace/CaregiverAdaptationCard.tsx", "utf8");
assert.match(caregiverCapacityPersistence, /accepted_outgoing/);
assert.match(caregiverCapacityPersistence, /open_or_partially_covered_responsibility_gaps/);
assert.match(caregiverAdaptationCard, /Handoffs involving you in the last 90 days/);
assert.match(caregiverCapacityPersistence, /care_demand_reconciliation/);
assert.match(caregiverCapacityPersistence, /assigned_unresolved_open_loops/);
assert.match(caregiverAdaptationCard, /Care-demand cross-check/);
assert.match(caregiverAdaptationCard, /pending handoffs from you/);
assert.match(caregiverAdaptationCard, /Estimate is older than 45 days|older than 45 days/);
assert.match(caregiverAdaptationCard, /Request temporary respite support/);
assert.match(caregiverAdaptationCard, /Mark respite complete/);
assert.match(caregiverAdaptationCard, /not independently verified/);
assert.match(caregiverCapacityPersistence, /\/caregiver\/adaptation\/respite-requests/);
assert.match(caregiverCapacityPersistence, /estimate_status: "reported" \| "stale"/);
assert.match(caregiverCapacityPersistence, /is_expired: boolean/);
assert.match(caregiverCapacityPersistence, /accepted_incoming_respite_requests_count_as_demand|respite_requests/);
