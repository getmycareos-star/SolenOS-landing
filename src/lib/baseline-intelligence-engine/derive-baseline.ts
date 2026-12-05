import {
  BASELINE_MIN_OBSERVATIONS,
  BASELINE_PATTERNS,
} from "./contract-constants";
import type { BaselineDomain, BaselineFact, BaselineDeviation } from "./types";
import type { CanonicalCareEvent } from "../situation-entry/types";

type TimedEvent = {
  event: CanonicalCareEvent;
  timestamp: string;
  temporalBasis: "event_time" | "ingestion_time_fallback";
  temporalPrecision: "exact" | "approximate" | "range" | "unknown";
};

function validDate(value: string | undefined): boolean {
  return Boolean(value && Number.isFinite(Date.parse(value)));
}

function timedEvent(event: CanonicalCareEvent): TimedEvent | null {
  const eventTime = event.event_time;
  const precision = eventTime?.type ?? "unknown";
  const explicitEventTime = precision !== "unknown" && validDate(eventTime?.start);
  const timestamp = explicitEventTime ? eventTime!.start! : event.ingestion_time;
  if (!validDate(timestamp)) return null;
  return {
    event,
    timestamp,
    temporalBasis: explicitEventTime ? "event_time" : "ingestion_time_fallback",
    temporalPrecision: precision,
  };
}

function eligible(event: CanonicalCareEvent): boolean {
  // Provisional and unparsed text is not a stable source for a personal baseline.
  return ![
    "provisional",
    "unparsed_raw",
    "invalidated",
    "superseded",
    "rejected",
    "withdrawn",
    "deleted_by_caregiver",
  ].includes(event.status);
}

function searchableEventText(event: CanonicalCareEvent): string {
  const attributeText = Object.entries(event.attributes ?? {})
    .flatMap(([key, value]) => [key, ...(Array.isArray(value) ? value : [value])])
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return [event.raw_input, event.extracted_type, attributeText].filter(Boolean).join(" ");
}

/** Return every supported dimension; a care event may legitimately span domains. */
export function domainsForEvent(event: CanonicalCareEvent): BaselineDomain[] {
  const text = searchableEventText(event);
  return [...new Set(
    BASELINE_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ domain }) => domain),
  )];
}

function confidenceFromEvidence(
  count: number,
  spanDays: number,
  hasUnknownTime: boolean,
): BaselineFact["confidence"] {
  if (hasUnknownTime || count < 3 || spanDays < 14) return "low";
  if (count >= 5 && spanDays >= 30) return "high";
  return "medium";
}

function coverageFromEvidence(count: number, spanDays: number): NonNullable<BaselineFact["coverage_status"]> {
  if (count < 2 || spanDays < 14) return "sparse";
  if (count >= 5 && spanDays >= 30) return "well_distributed";
  return "repeated";
}

function explicitDirection(text: string): "worsening" | "improving" | "unknown" {
  const worsening = /\b(worse|worsening|declin(?:e|ed|ing)|less|reduced|stopped|unable to|not able to|more confused|more agitated|more difficult|greater difficulty|increased difficulty|increasing(?:ly) difficult)\b/i.test(text);
  const improving = /\b(better|improved|improving|recovering|calmer|eating better|sleeping better|back to (?:usual|normal))\b/i.test(text);
  if (worsening === improving) return "unknown";
  return worsening ? "worsening" : "improving";
}

export function computeDomainTrajectory(
  domainEvents: { raw_input: string; timestamp: string }[],
): "stable" | "worsening" | "improving" | "unknown" {
  if (domainEvents.length < 2) return "unknown";
  const ordered = [...domainEvents].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const recent = ordered.slice(-3);
  const directions = recent.map((event) => explicitDirection(event.raw_input));
  const worseningCount = directions.filter((value) => value === "worsening").length;
  const improvingCount = directions.filter((value) => value === "improving").length;
  if (worseningCount >= 2 && worseningCount > improvingCount) return "worsening";
  if (improvingCount >= 2 && improvingCount > worseningCount) return "improving";
  // Absence of worsening words is not evidence of stability.
  const explicitStableCount = recent.filter((event) =>
    /\b(stable|unchanged|no change|same as usual|usual pattern continues)\b/i.test(event.raw_input),
  ).length;
  if (explicitStableCount >= 2) return "stable";
  return "unknown";
}

export function computeRecencyWeight(timestamp: string, now: Date): number {
  const observed = new Date(timestamp);
  const diffDays = (now.getTime() - observed.getTime()) / (1000 * 60 * 60 * 24);
  if (!Number.isFinite(diffDays) || diffDays < 0) return 0;
  if (diffDays <= 1) return 1.0;
  if (diffDays <= 7) return 0.8;
  if (diffDays <= 30) return 0.5;
  return 0.3;
}

export function deriveBaselineFacts(
  events: CanonicalCareEvent[],
  excludeEventIds: Set<string> = new Set(),
  asOf = new Date(),
): BaselineFact[] {
  const byDomain = new Map<BaselineDomain, TimedEvent[]>();
  const seen = new Set<string>();

  for (const event of events) {
    if (excludeEventIds.has(event.id) || !eligible(event) || seen.has(event.id)) continue;
    seen.add(event.id);
    const timed = timedEvent(event);
    if (!timed || Date.parse(timed.timestamp) > asOf.getTime()) continue;
    for (const domain of domainsForEvent(event)) {
      const bucket = byDomain.get(domain) ?? [];
      bucket.push(timed);
      byDomain.set(domain, bucket);
    }
  }

  const facts: BaselineFact[] = [];
  for (const [domain, rows] of byDomain) {
    const ordered = [...rows].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (ordered.length < BASELINE_MIN_OBSERVATIONS) continue;
    const first = ordered[0]!;
    const last = ordered[ordered.length - 1]!;
    const spanDays = Math.max(0, (Date.parse(last.timestamp) - Date.parse(first.timestamp)) / 86_400_000);
    const hasFallbackTime = ordered.some((row) => row.temporalBasis === "ingestion_time_fallback");
    const hasImpreciseEventTime = ordered.some((row) => row.temporalPrecision !== "exact");
    const hasLowTemporalQuality = hasFallbackTime || hasImpreciseEventTime;
    const eventIds = [...new Set(ordered.map((row) => row.event.id))];
    const confidence = confidenceFromEvidence(eventIds.length, spanDays, hasLowTemporalQuality);
    const temporalPrecision = hasFallbackTime
      ? "unknown"
      : ordered.some((row) => row.temporalPrecision === "range")
        ? "range"
        : ordered.some((row) => row.temporalPrecision === "approximate")
          ? "approximate"
          : "exact";
    const domainEvents = ordered.map((row) => ({
      raw_input: row.event.raw_input,
      timestamp: row.timestamp,
    }));
    facts.push({
      domain,
      label: `Observed ${domain.replace(/_/g, " ")} information across ${eventIds.length} distinct care updates`,
      source_event_ids: eventIds,
      first_observed_at: first.timestamp,
      last_observed_at: last.timestamp,
      observation_count: eventIds.length,
      confidence,
      trajectory: computeDomainTrajectory(domainEvents),
      recency_weight: computeRecencyWeight(last.timestamp, asOf),
      temporal_basis: hasFallbackTime ? "ingestion_time_fallback" : "event_time",
      temporal_precision: temporalPrecision,
      observation_span_days: Math.round(spanDays * 10) / 10,
      coverage_status: hasLowTemporalQuality
        ? "unknown"
        : coverageFromEvidence(eventIds.length, spanDays),
    });
  }
  return facts;
}

function classifyTiming(text: string): NonNullable<BaselineDeviation["change_timing"]> {
  if (/\b(suddenly|all of a sudden|overnight|within hours|abruptly)\b/i.test(text)) return "sudden_reported";
  if (/\b(gradually|progressively|over (?:the )?(?:past |last )?(?:days|weeks|months)|increasing(?:ly)? over time)\b/i.test(text)) return "gradual_reported";
  if (/\b(again|repeatedly|keeps? happening|every (?:day|week|night)|recurring)\b/i.test(text)) return "recurring";
  if (/\b(comes and goes|on and off|intermittent(?:ly)?)\b/i.test(text)) return "intermittent";
  if (/\b(still|continues|continuing|persistent(?:ly)?)\b/i.test(text)) return "persistent";
  return "unknown";
}

function isExplicitDeviation(text: string): boolean {
  return /\b(new|newly|started|began|stopped|no longer|more|less|reduced|increased|worse|worsening|improved|improving|better|again|returned|suddenly|abruptly|overnight|fell|had (?:a )?fall|experienced a fall|refused|missed|not eating|not sleeping|no appetite|new difficulty|new problem|unable to|needs? help|requires? assistance|not able to|different from usual|unusual for)\b/i.test(text);
}

function classifyDeviation(text: string): BaselineDeviation["deviation_type"] {
  if (/\b(returned|again|reappeared|came back)\b/i.test(text)) return "return";
  const direction = explicitDirection(text);
  if (direction === "worsening") return "escalation";
  if (direction === "improving") return "improvement";
  if (/\b(new|newly|started|began)\b/i.test(text)) return "new";
  return "pattern_shift";
}

export function detectDeviations(input: {
  baseline_facts: BaselineFact[];
  events_created: CanonicalCareEvent[];
  all_events: CanonicalCareEvent[];
  as_of?: string;
}): BaselineDeviation[] {
  const asOf = input.as_of && validDate(input.as_of) ? Date.parse(input.as_of) : Date.now();
  const deviations: BaselineDeviation[] = [];
  const baselineByDomain = new Map(input.baseline_facts.map((fact) => [fact.domain, fact]));
  const allEligible = input.all_events.filter(eligible);
  const seenEventIds = new Set<string>();

  for (const event of input.events_created) {
    if (!eligible(event) || seenEventIds.has(event.id)) continue;
    seenEventIds.add(event.id);
    const text = searchableEventText(event);
    if (!isExplicitDeviation(text)) continue;
    const eventTime = timedEvent(event);
    if (!eventTime || Date.parse(eventTime.timestamp) > asOf) continue;
    const matchedDomains = domainsForEvent(event);
    for (const domain of matchedDomains) {
      const baseline = baselineByDomain.get(domain);
      const prior = allEligible.filter((candidate) => {
        if (candidate.id === event.id || !domainsForEvent(candidate).includes(domain)) return false;
        const candidateTime = timedEvent(candidate);
        // Future and later-recorded observations must not leak into the
        // historical comparison for this event.
        return Boolean(
          candidateTime && eventTime &&
          Date.parse(candidateTime.timestamp) <= Date.parse(eventTime.timestamp),
        );
      });
      if (!baseline && prior.length === 0) {
        deviations.push({
          domain,
          observation: event.raw_input.slice(0, 150),
          deviation_type: "new",
          compared_to_baseline: "No established pattern is available yet; this is a first recorded change report.",
          source_event_id: event.id,
          is_unusual_for_person: false,
          confidence: "low",
          deviation_direction: "unknown",
          change_timing: classifyTiming(text),
          related_observation_count: 1,
          first_observed_at: eventTime?.timestamp,
          last_observed_at: eventTime?.timestamp,
          cross_cutting_difficulty: /\b(difficult|difficulty|unable to|needs? help|requires? assistance|struggl(?:e|ing))\b/i.test(text),
        });
        continue;
      }
      if (!baseline) continue;
      const direction = explicitDirection(text);
      const type = classifyDeviation(text);
      const related = [...new Map(
        [...prior, event].map((row) => [row.id, row]),
      ).values()].map(timedEvent).filter((row): row is TimedEvent => Boolean(row));
      const ordered = related.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      deviations.push({
        domain,
        observation: event.raw_input.slice(0, 150),
        deviation_type: type,
        compared_to_baseline: baseline.label,
        source_event_id: event.id,
        // Improvement and ambiguous shifts are not automatically deterioration.
        is_unusual_for_person: direction === "worsening" || type === "return",
        confidence: baseline.confidence === "high" && eventTime?.temporalBasis === "event_time" ? "medium" : "low",
        deviation_direction: direction === "worsening" ? "escalation" : direction === "improving" ? "improvement" : "unknown",
        change_timing: classifyTiming(text),
        related_observation_count: ordered.length,
        first_observed_at: ordered[0]?.timestamp,
        last_observed_at: ordered[ordered.length - 1]?.timestamp,
        cross_cutting_difficulty: /\b(difficult|difficulty|unable to|needs? help|requires? assistance|struggl(?:e|ing))\b/i.test(text),
      });
    }
  }
  return deviations;
}
