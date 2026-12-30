/** Regression contracts for person-specific longitudinal baseline monitoring. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { CanonicalCareEvent } from "../src/lib/situation-entry/types";
import {
  computeDomainTrajectory,
  deriveBaselineFacts,
  detectDeviations,
  domainsForEvent,
} from "../src/lib/baseline-intelligence-engine/derive-baseline";

function event(
  id: string,
  raw_input: string,
  occurredAt: string | null,
  ingestionTime: string,
  status = "committed",
  precision: "exact" | "approximate" | "range" = "exact",
): CanonicalCareEvent {
  return {
    id,
    timestamp: occurredAt ?? ingestionTime,
    event_time: {
      type: occurredAt ? precision : "unknown",
      ...(occurredAt ? { start: occurredAt } : {}),
      confidence: occurredAt ? 1 : 0,
    },
    ingestion_time: ingestionTime,
    raw_input,
    extracted_type: "observation",
    entities: [],
    attributes: {},
    uncertainty: [],
    source: "user_input",
    root_event_id: null,
    situation_id: null,
    document_id: null,
    status: status as CanonicalCareEvent["status"],
    integrity: {} as CanonicalCareEvent["integrity"],
    priority: {} as CanonicalCareEvent["priority"],
  };
}

const asOf = new Date("2026-06-01T00:00:00.000Z");

// A single event can describe more than one dimension.
{
  const row = event(
    "multi",
    "She is sleeping poorly, more confused, and needs help walking.",
    "2026-05-20T08:00:00.000Z",
    "2026-05-30T08:00:00.000Z",
  );
  const domains = domainsForEvent(row);
  assert(domains.includes("physical_condition"), "sleeping must match the physical-condition domain");
  const pluralSleep = event("plural-sleep", "She sleeps poorly most nights.", "2026-05-21T08:00:00.000Z", "2026-05-21T08:01:00.000Z");
  assert(domainsForEvent(pluralSleep).includes("physical_condition"), "sleeps must match the physical-condition domain");
  assert(domains.includes("cognitive_memory"));
  assert(domains.includes("mobility"));
  assert(domains.includes("daily_function_independence"));
}

// Baselines use event time, not the later ingestion timestamp.
{
  const rows = [
    event("sleep-1", "Sleep is usually settled.", "2026-04-01T08:00:00.000Z", "2026-05-01T08:00:00.000Z"),
    event("sleep-2", "Sleep is unchanged from the usual pattern.", "2026-04-20T08:00:00.000Z", "2026-05-30T08:00:00.000Z"),
    event("sleep-3", "Sleep remains part of her usual pattern.", "2026-04-25T08:00:00.000Z", "2026-05-31T08:00:00.000Z"),
  ];
  const facts = deriveBaselineFacts(rows, new Set(), asOf);
  const sleep = facts.find((fact) => fact.domain === "physical_condition");
  assert(sleep, "physical baseline should be derived from eligible history");
  assert.equal(sleep.first_observed_at, "2026-04-01T08:00:00.000Z");
  assert.equal(sleep.last_observed_at, "2026-04-25T08:00:00.000Z");
  assert.equal(sleep.temporal_basis, "event_time");
  assert.equal(sleep.confidence, "medium");
  assert.equal(sleep.trajectory, "unknown", "neutral reports must not be mislabelled stable");
  const twoPointBaseline = deriveBaselineFacts(rows.slice(0, 2), new Set(), asOf)
    .find((fact) => fact.domain === "physical_condition");
  assert(twoPointBaseline);
  assert.equal(twoPointBaseline.confidence, "low", "two observations alone do not establish a confident personal baseline");
}

// Missing event time is disclosed and cannot create a confident baseline.
{
  const facts = deriveBaselineFacts([
    event("unknown-1", "Usually sleeps well.", null, "2026-05-01T08:00:00.000Z"),
    event("unknown-2", "Sleep remains usual.", null, "2026-05-20T08:00:00.000Z"),
  ], new Set(), asOf);
  const sleep = facts.find((fact) => fact.domain === "physical_condition");
  assert(sleep);
  assert.equal(sleep.temporal_basis, "ingestion_time_fallback");
  assert.equal(sleep.temporal_precision, "unknown");
  assert.equal(sleep.confidence, "low");
}

// Approximate event time stays event-time provenance, but lowers confidence.
{
  const facts = deriveBaselineFacts([
    event("approx-1", "Usually sleeps well.", "2026-04-01T08:00:00.000Z", "2026-04-02T08:00:00.000Z", "committed", "approximate"),
    event("approx-2", "Sleep remains usual.", "2026-04-20T08:00:00.000Z", "2026-04-21T08:00:00.000Z", "committed", "approximate"),
  ], new Set(), asOf);
  const sleep = facts.find((fact) => fact.domain === "physical_condition");
  assert(sleep);
  assert.equal(sleep.temporal_basis, "event_time");
  assert.equal(sleep.temporal_precision, "approximate");
  assert.equal(sleep.confidence, "low");
  assert.equal(sleep.coverage_status, "unknown");
}

// Provisional and unparsed records must not establish a baseline.
{
  const facts = deriveBaselineFacts([
    event("valid-1", "Walking is part of the usual routine.", "2026-04-01T08:00:00.000Z", "2026-04-01T08:00:00.000Z"),
    event("provisional", "Walking is normally independent.", "2026-04-15T08:00:00.000Z", "2026-04-15T08:00:00.000Z", "provisional"),
    event("unparsed", "Walking is usually independent.", "2026-04-20T08:00:00.000Z", "2026-04-20T08:00:00.000Z", "unparsed_raw"),
    event("rejected", "Walking is usually independent.", "2026-04-22T08:00:00.000Z", "2026-04-22T08:00:00.000Z", "rejected"),
    event("withdrawn", "Walking is usually independent.", "2026-04-23T08:00:00.000Z", "2026-04-23T08:00:00.000Z", "withdrawn"),
    event("deleted", "Walking is usually independent.", "2026-04-24T08:00:00.000Z", "2026-04-24T08:00:00.000Z", "deleted_by_caregiver"),
  ], new Set(), asOf);
  assert.equal(facts.some((fact) => fact.domain === "mobility"), false);
}

// No directional language means unknown, not stable.
assert.equal(computeDomainTrajectory([
  { raw_input: "She slept seven hours.", timestamp: "2026-04-01T08:00:00.000Z" },
  { raw_input: "She slept seven hours again.", timestamp: "2026-04-20T08:00:00.000Z" },
]), "unknown");

// Explicitly stable observations may establish a stable descriptive trajectory.
assert.equal(computeDomainTrajectory([
  { raw_input: "Her sleep is stable.", timestamp: "2026-04-01T08:00:00.000Z" },
  { raw_input: "Sleep is unchanged.", timestamp: "2026-04-20T08:00:00.000Z" },
]), "stable");

// A first report is not automatically unusual when no personal baseline exists.
{
  const first = event(
    "first",
    "She suddenly became confused this morning.",
    "2026-05-30T08:00:00.000Z",
    "2026-05-30T08:01:00.000Z",
  );
  const results = detectDeviations({
    baseline_facts: [],
    events_created: [first],
    all_events: [first],
  });
  const cognitive = results.find((item) => item.domain === "cognitive_memory");
  assert(cognitive);
  assert.equal(cognitive.is_unusual_for_person, false);
  assert.equal(cognitive.confidence, "low");
  assert.equal(cognitive.change_timing, "sudden_reported");
}

// Ordinary sleep wording must not be mistaken for a fall incident.
{
  const normal = event("normal-sleep", "She usually falls asleep around 9 pm.", "2026-05-20T08:00:00.000Z", "2026-05-20T08:01:00.000Z");
  const results = detectDeviations({ baseline_facts: [], events_created: [normal], all_events: [normal], as_of: "2026-06-01T00:00:00.000Z" });
  assert.equal(results.length, 0);
  const incident = event("fall-incident", "She had a fall while walking.", "2026-05-21T08:00:00.000Z", "2026-05-21T08:01:00.000Z");
  const incidentResults = detectDeviations({ baseline_facts: [], events_created: [incident], all_events: [incident], as_of: "2026-06-01T00:00:00.000Z" });
  assert(incidentResults.some((item) => item.domain === "mobility"));
}

// Falling asleep is a sleep observation, not a mobility fall.
{
  const sleep = event("fall-asleep", "She falls asleep around 9 pm.", "2026-05-20T08:00:00.000Z", "2026-05-20T08:01:00.000Z");
  const domains = domainsForEvent(sleep);
  assert(domains.includes("physical_condition"));
  assert.equal(domains.includes("mobility"), false);
}

// Future-dated care events must not become current deviations.
{
  const future = event("future", "She suddenly became more confused.", "2026-06-20T08:00:00.000Z", "2026-05-20T08:00:00.000Z");
  const results = detectDeviations({
    baseline_facts: [],
    events_created: [future],
    all_events: [future],
    as_of: "2026-06-01T00:00:00.000Z",
  });
  assert.equal(results.length, 0);
}

// Gradual and recurrent timing labels require explicit wording in the source.
{
  const baseline = {
    domain: "mobility" as const,
    label: "Prior mobility observations",
    source_event_ids: ["old-1", "old-2"],
    first_observed_at: "2026-03-01T08:00:00.000Z",
    last_observed_at: "2026-04-01T08:00:00.000Z",
    observation_count: 2,
    confidence: "medium" as const,
    trajectory: "unknown" as const,
  };
  const gradual = event(
    "gradual",
    "Walking has gradually become more difficult over the past three weeks.",
    "2026-05-25T08:00:00.000Z",
    "2026-05-25T08:01:00.000Z",
  );
  const results = detectDeviations({
    baseline_facts: [baseline],
    events_created: [gradual],
    all_events: [gradual],
  });
  const mobility = results.find((item) => item.domain === "mobility");
  assert(mobility);
  assert.equal(mobility.change_timing, "gradual_reported");
  assert.equal(mobility.cross_cutting_difficulty, true);
}

// Persisted observation-span facts are displayed without implying that the
// first recorded observation is the real-world onset of a change.
{
  const component = fs.readFileSync(
    path.join(process.cwd(), "src/components/mvp-workspace/PersonalBaselineMonitoringPanel.tsx"),
    "utf8",
  );
  assert.match(component, /related_observation_count\?: number \| null/);
  assert.match(component, /first_observed_at\?: string \| null/);
  assert.match(component, /last_observed_at\?: string \| null/);
  assert.match(component, /function observationSpanLabel/);
  assert.match(component, /dates for these reports are not available/);
  assert.match(component, /function reportedTimingLabel/);
  assert.match(component, /The notes describe this change as sudden/);
  assert.match(component, /The notes describe this change as gradual/);
  assert.match(component, /We only describe a change as sudden or gradual when the notes say so/);
  assert.doesNotMatch(component, /knownDomains\.size/);
}

// Functional ability comparisons must name the measure being compared.
{
  const component = fs.readFileSync(
    path.join(process.cwd(), "src/components/mvp-workspace/PersonalBaselineMonitoringPanel.tsx"),
    "utf8",
  );
  assert.match(component, /measure\?: string/);
  assert.match(component, /change_basis\?: string/);
  assert.match(component, /function functionalMeasureLabel/);
  assert.match(component, /These notes describe different things, so we cannot compare them fairly/);
  assert.match(component, /The amount of help varied between reports/);
  assert.match(component, /what the person could do, what help was needed and what help was given/);
  assert.match(component, /completed this activity independently or with difficulty/);
  assert.match(component, /latest_help_received\?:/);
  assert.match(component, /same_observation_as_current_ability/);
  assert.match(component, /Help recorded as given separately/);
  assert.match(component, /does not tell us how much help was needed/);
}

console.log("PERSONAL_BASELINE_MONITORING_CONTRACT=PASS");


// The backend's person-understanding projection is surfaced as a read-only,
// caregiver-readable section in the existing Care Record response.
{
  const component = fs.readFileSync(
    path.join(process.cwd(), "src/components/mvp-workspace/LCRCurrentUnderstanding.tsx"),
    "utf8",
  );
  assert.match(component, /type PersonUnderstandingDimension/);
  assert.match(component, /person_understanding\?: PersonUnderstanding/);
  assert.match(component, /What we understand about their usual life/);
  assert.match(component, /saved details, not how often the person was observed/);
  assert.match(component, /dimension\.status === "partial" \? "At least "/);
  assert.match(component, /missing information does not mean that nothing has changed/);
  assert.match(component, /dimension\.baseline_status === "established"/);
  assert.match(component, /Usual pattern reported by a caregiver/);
  assert.match(component, /A possible usual pattern still needs review/);
  assert.match(component, /Shared with the care team/);
  assert.match(component, /Private to the caregiver who added it/);
  assert.match(component, /record\.reporter_attributed/);
  assert.match(component, /Preferences recorded/);
  assert.match(component, /Other personal context recorded/);
  assert.doesNotMatch(component, /record\.reported_by/);
  assert.match(component, /covered observation period and complete available source history/);
  assert.match(component, /This comparison is provisional and does not establish a usual pattern/);
  assert.match(component, /Comparison period:/);
  assert.match(component, /A personal baseline is established for at least one specific area/);
  assert.match(component, /Some personal baseline records could not be checked/);
  assert.match(component, /Behaviour and mood records could not all be checked/);
  assert.match(component, /missing details should not be treated as evidence that nothing has changed/);
  assert.match(component, /Reported by a caregiver/);
  assert.match(component, /When it happened:/);
  assert.match(component, /Saved:/);
  assert.match(component, /Recorded help with everyday activities/);
  assert.match(component, /Ability recorded:/);
  assert.match(component, /Help noted as needed:/);
  assert.match(component, /Help recorded as received:/);
  assert.match(component, /The recorded level of help varied across observations/);
  assert.match(component, /There is no single direction of change/);
  assert.match(component, /Some ability to do this independently was recorded/);
  assert.match(component, /Observed by:/);
  assert.match(component, /Compared using .* recorded observations in this retrieved sample/);
  assert.match(component, /Decisions and what happened next/);
  assert.match(component, /How they express choices/);
  assert.match(component, /How they communicated:/);
  assert.match(component, /Support used:/);
  assert.match(component, /Agreement was inferred rather than directly confirmed/);
  assert.match(component, /This was expressed at an earlier time/);
  assert.match(component, /It has not been confirmed as a current wish/);
  assert.match(component, /An AI-generated interpretation is awaiting review/);
  assert.match(component, /record\.person_voice_attribution\?\.wording_status === "ai_generated_inference_not_person_expression"/);
  assert.match(component, /record\.reporter_attributed/);
  assert.doesNotMatch(component, /record\.reported_by/);
  assert.match(component, /Recorded as a direct expression; currentness and exact wording have not been independently verified/);
  assert.match(component, /Decisions recorded/);
  assert.match(component, /Reported outcomes/);
  assert.match(component, /This decision was withdrawn/);
  assert.match(component, /This decision is marked closed/);
  assert.match(component, /Still to check/);
  assert.match(component, /A recorded decision does not prove that an action happened/);
  assert.match(component, /not a confirmed usual ability/);
  assert.match(component, /An activity that was not observed remains unknown/);
  assert.match(component, /substantial change in the recorded level of help needs human review/);
  assert.match(component, /clinical urgency has not been assessed/);
  assert.match(component, /dimension\.status === "unknown"/);
  assert.match(component, /personhood_record_count\?: number/);
  assert.match(component, /policy_version\?: string \| null/);
}
