import assert from "node:assert/strict";
import fs from "node:fs";

const panel = fs.readFileSync(
  "src/components/mvp-workspace/SafetyIncidentPanel.tsx",
  "utf8",
);

assert.match(panel, /fall_report_count\?: number \| null/);
assert.match(panel, /near_fall_report_count\?: number \| null/);
assert.match(panel, /event_subtypes\?: string\[\]/);
assert.match(panel, /reported_at\?: string \| null/);
assert.match(panel, /source_report_times\?: Array/);
assert.match(panel, /Reported: \{reportTimeLabel\}/);
assert.match(panel, /incomplete_source_families\?: string\[\]/);
assert.match(panel, /finding\.fall_report_count === "number"/);
assert.match(panel, /finding\.near_fall_report_count === "number"/);
assert.match(panel, /reported fall/);
assert.match(panel, /reported near-fall/);
assert.match(panel, /kind === "near_fall" \? "Near-fall"/);
assert.match(panel, /caregivers\.find\(\(caregiver\) => caregiver\.id === reportedById\)/);
assert.match(panel, /const observerId = record\.observer_caregiver_id/);
assert.match(panel, /const reportedById = record\.reported_by_caregiver_id/);
assert.match(panel, /const recorderId = record\.recorded_by_caregiver_id \|\| record\.created_by_caregiver_id/);
assert.match(panel, /Some care information could not be checked for this review/);
assert.match(panel, /do not treat missing results as confirmation that no concern exists/);
assert.doesNotMatch(
  panel,
  /finding\.fall_report_count \?\? 0|finding\.near_fall_report_count \?\? 0/,
  "missing subtype counts must not be displayed as zero",
);

console.log("✓ safety findings distinguish falls from near-falls");
console.log("✓ incomplete source coverage is visible to caregivers");
console.log("✓ absent subtype counts are not fabricated as zero");
