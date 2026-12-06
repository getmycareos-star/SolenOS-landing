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

const dailyCareSource = fs.readFileSync("src/app/workspace/daily-care/page.tsx", "utf8");
assert(dailyCareSource.includes("useCaregiverAdaptationPolicy"),
  "Daily Care uses the shared adaptation policy");
assert(dailyCareSource.includes("const visibleCaptureOptions = adaptationLoading"),
  "Daily Care does not reduce choices while adaptation state is loading");

console.log("Adaptation Engine policy and workflow integration checks passed.");
