/**
 * Adaptation Engine policy.
 *
 * Converts explicit caregiver preferences and bounded, recent burden signals
 * into presentation/workflow constraints. It never changes care facts,
 * urgency, safety visibility, or LCR provenance.
 */
export type AdaptationLevel = "standard" | "simplified" | "minimal";
export type AdaptationSignal = {
  kind: "capacity_check_in" | "burden_source_reported" | "support_changed" | "recovery_reported";
  occurredAt: string;
  source: "caregiver_report" | "explicit_preference" | "product_observation";
  data: Record<string, unknown>;
};
export type AdaptationPreferences = {
  communication_style?: "concise" | "balanced" | "detailed";
  response_length?: "short" | "standard" | "expanded";
  interaction_density?: "reduced" | "standard" | "expanded";
  reminder_tolerance?: "low" | "standard";
  preferred_check_in?: "never" | "weekly" | "when_needed";
  accessibility_needs?: string[];
};
export type AdaptationPolicy = {
  level: AdaptationLevel;
  maxNonCriticalActions: 1 | 2 | 4;
  responseLength: "short" | "standard" | "expanded";
  interactionDensity: "reduced" | "standard" | "expanded";
  askOneQuestionAtATime: boolean;
  deferNonUrgentEducation: boolean;
  suppressNonEssentialPrompts: boolean;
  preserveSafetyInformation: true;
  preserveCareRecordContent: true;
  reasonCodes: string[];
  expiresAt: string | null;
};

const DAY = 24 * 60 * 60 * 1000;
const MAX_SIGNAL_AGE_DAYS = 21;

/** Latest explicit report wins; old reports expire rather than becoming permanent labels. */
function recentSignals(signals: readonly AdaptationSignal[], now: number): AdaptationSignal[] {
  return signals.filter((signal) => {
    const timestamp = Date.parse(signal.occurredAt);
    return signal.source === "caregiver_report"
      && Number.isFinite(timestamp)
      && timestamp <= now + DAY
      && now - timestamp <= MAX_SIGNAL_AGE_DAYS * DAY;
  });
}

function reportedCapacityLevel(signals: readonly AdaptationSignal[]): "normal" | "limited" | "very_limited" | null {
  const latest = [...signals]
    .filter((signal) => signal.source === "caregiver_report" && (signal.kind === "capacity_check_in" || signal.kind === "recovery_reported"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  if (!latest) return null;
  const value = latest.data.capacity;
  if (value === "very_limited") return "very_limited";
  if (latest.kind === "recovery_reported") return value === "normal" ? "normal" : null;

  // Explicit wellbeing answers may reduce nonessential interaction load.
  // They are caregiver disclosures, never inferred from product telemetry.
  const severe = latest.data.emotional_exhaustion === "severe" ||
    latest.data.stress_overwhelm === "unable_to_manage" ||
    latest.data.sleep === "severely_disrupted" ||
    latest.data.available_time === "very_limited" ||
    latest.data.respite_need === "urgent" ||
    latest.data.responsibility_difficulty === "unmanageable";
  if (severe) return "very_limited";
  const pressureDimensions: Array<[string, string[]]> = [
    ["emotional_exhaustion", ["moderate", "high", "severe"]],
    ["stress_overwhelm", ["somewhat_overwhelmed", "overwhelmed", "unable_to_manage"]],
    ["sleep", ["disrupted", "severely_disrupted"]],
    ["available_time", ["limited", "very_limited"]],
    ["support_available", ["none", "limited"]],
    ["care_confidence", ["uncertain", "low"]],
    ["condition_understanding", ["some_questions", "uncertain", "needs_explanation"]],
    ["responsibility_difficulty", ["difficult", "very_difficult", "unmanageable"]],
    ["respite_need", ["would_help", "needed", "urgent"]],
  ];
  const pressureCount = pressureDimensions.filter(([key, values]) =>
    values.includes(String(latest.data[key]))
  ).length;
  if (pressureCount > 0 || value === "limited") return "limited";
  return value === "normal" ? "normal" : null;
}

export function buildAdaptationPolicy(input: {
  preferences?: AdaptationPreferences;
  signals?: readonly AdaptationSignal[];
  now?: number;
}): AdaptationPolicy {
  const now = input.now ?? Date.now();
  const preferences = input.preferences ?? {};
  const signals = recentSignals(input.signals ?? [], now);
  const capacity = reportedCapacityLevel(signals);
  const latestCapacitySignal = [...signals]
    .filter((signal) => signal.source === "caregiver_report" && (signal.kind === "capacity_check_in" || signal.kind === "recovery_reported"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const latestBurdenSignal = [...signals]
    .filter((signal) => signal.kind === "burden_source_reported" && signal.source === "caregiver_report" && (signal.data.intensity === "moderate" || signal.data.intensity === "high"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  // Only an explicit normal-capacity or recovery report clears an older burden
  // report. An unknown check-in neither creates nor clears a burden signal.
  const latestClearingCapacitySignal = [...signals]
    .filter((signal) =>
      signal.source === "caregiver_report" &&
      ((signal.kind === "recovery_reported" && signal.data.capacity === "normal") ||
        (signal.kind === "capacity_check_in" && signal.data.capacity === "normal"))
    )
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const hasRecentBurdenReport = Boolean(
    latestBurdenSignal &&
    (!latestClearingCapacitySignal ||
      Date.parse(latestBurdenSignal.occurredAt) > Date.parse(latestClearingCapacitySignal.occurredAt))
  );
  const caregiverNeedsUnderstanding = Boolean(
    latestCapacitySignal &&
    (
      ["some_questions", "uncertain", "needs_explanation"].includes(String(latestCapacitySignal.data.condition_understanding)) ||
      ["uncertain", "low"].includes(String(latestCapacitySignal.data.care_confidence))
    )
  );
  const explicitMinimal = capacity === "very_limited";
  const simplified = capacity === "limited" || hasRecentBurdenReport;
  const level: AdaptationLevel = explicitMinimal ? "minimal" : simplified ? "simplified" : "standard";
  const preferenceDensity = preferences.interaction_density;
  const interactionDensity = preferenceDensity ?? (level === "standard" ? "standard" : "reduced");
  const responseLength = preferences.response_length ??
    (preferences.communication_style === "detailed" ? "expanded" :
      preferences.communication_style === "concise" || level !== "standard" ? "short" : "standard");
  const latestSignal = signals.reduce<AdaptationSignal | null>((latest, signal) =>
    !latest || Date.parse(signal.occurredAt) > Date.parse(latest.occurredAt) ? signal : latest, null);
  const expiresAt = latestSignal
    ? new Date(Date.parse(latestSignal.occurredAt) + MAX_SIGNAL_AGE_DAYS * DAY).toISOString()
    : null;
  const reasonCodes = [
    ...(explicitMinimal ? ["caregiver_reported_very_limited_capacity"] : []),
    ...(capacity === "limited" ? ["caregiver_reported_limited_capacity"] : []),
    ...(hasRecentBurdenReport ? ["recent_caregiver_reported_burden"] : []),
    ...(caregiverNeedsUnderstanding ? ["caregiver_reported_understanding_or_confidence_gap"] : []),
  ];
  return {
    level,
    maxNonCriticalActions: level === "minimal" ? 1 : level === "simplified" ? 2 : 4,
    responseLength,
    interactionDensity,
    askOneQuestionAtATime: level !== "standard",
    deferNonUrgentEducation: level !== "standard" && !caregiverNeedsUnderstanding,
    suppressNonEssentialPrompts: level !== "standard" || preferences.reminder_tolerance === "low",
    preserveSafetyInformation: true,
    preserveCareRecordContent: true,
    reasonCodes,
    expiresAt,
  };
}

/** Safety-critical items are never eligible for adaptation suppression. */
export function mayDeferAdaptationItem(item: { priority: string; safetyCritical?: boolean }): boolean {
  return item.safetyCritical !== true && ["low", "normal", "routine", "non_urgent"].includes(item.priority.toLowerCase());
}
