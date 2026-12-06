import assert from "node:assert/strict";
import { buildAdaptationPolicy, mayDeferAdaptationItem } from "../src/lib/adaptation-engine";

const now = Date.parse("2026-12-06T12:00:00.000Z");
assert.equal(buildAdaptationPolicy({ now }).level, "standard");
const limited = buildAdaptationPolicy({ now, signals: [{
  kind: "capacity_check_in", occurredAt: "2026-12-05T12:00:00.000Z",
  source: "caregiver_report", data: { capacity: "limited" },
}] });
assert.equal(limited.level, "simplified");
assert.equal(limited.maxNonCriticalActions, 2);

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
assert.equal(mayDeferAdaptationItem({ priority: "normal" }), true);
assert.equal(mayDeferAdaptationItem({ priority: "critical" }), false);
assert.equal(mayDeferAdaptationItem({ priority: "high" }), false);
assert.equal(mayDeferAdaptationItem({ priority: "unknown" }), false, "unknown priority must fail safe");
assert.equal(mayDeferAdaptationItem({ priority: "normal", safetyCritical: true }), false);
console.log("Adaptation Engine policy checks passed.");
