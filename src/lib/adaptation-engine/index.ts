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

export type CaregiverCapacityAssessmentSnapshot = {
  dimensions?: Record<string, { status?: string; latest_value?: string | null; occurred_at?: string | null }>;
};

function reportedCapacityLevel(
  signals: readonly AdaptationSignal[],
  assessment?: CaregiverCapacityAssessmentSnapshot | null,
): "normal" | "limited" | "very_limited" | null {
  const ordered = [...signals]
    .filter((signal) => signal.source === "caregiver_report" && (signal.kind === "capacity_check_in" || signal.kind === "recovery_reported"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  const latest = ordered[0];
  const latestKnownCapacity = assessment?.dimensions ? null : ordered.find((signal) =>
    signal.data.capacity === "very_limited" ||
    signal.data.capacity === "limited" ||
    signal.data.capacity === "normal"
  );
  const dimensionValue = (key: string): string | null => {
    if (assessment?.dimensions) {
      const dimension = assessment.dimensions[key];
      return dimension?.status === "reported" && typeof dimension.latest_value === "string"
        ? dimension.latest_value
        : null;
    }
    const signal = ordered.find((item) =>
      typeof item.data[key] === "string" && item.data[key] !== "unknown"
    );
    return signal ? String(signal.data[key]) : null;
  };

  const availableTime = dimensionValue("available_time");
  const severe = [
    ["emotional_exhaustion", "severe"],
    ["stress_overwhelm", "unable_to_manage"],
    ["sleep", "severely_disrupted"],
    ["available_time", "very_limited"],
    ["care_confidence", "low"],
    ["condition_understanding", "needs_explanation"],
    ["responsibility_difficulty", "unmanageable"],
    ["respite_need", "urgent"],
  ].some(([key, value]) => dimensionValue(key) === value);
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
    values.includes(String(dimensionValue(key)))
  ).length;
  if (pressureCount > 0 || availableTime === "limited" || latestKnownCapacity?.data.capacity === "limited") {
    return "limited";
  }
  if (availableTime === "some" || availableTime === "available" || latestKnownCapacity?.data.capacity === "normal") {
    return "normal";
  }
  if (latest?.kind === "recovery_reported" && latest.data.capacity === "normal") return "normal";
  if (latestKnownCapacity?.data.capacity === "very_limited") return "very_limited";
  return null;
}

export function buildAdaptationPolicy(input: {
  preferences?: AdaptationPreferences;
  signals?: readonly AdaptationSignal[];
  caregiverCapacityAssessment?: CaregiverCapacityAssessmentSnapshot | null;
  now?: number;
}): AdaptationPolicy {
  const now = input.now ?? Date.now();
  const preferences = input.preferences ?? {};
  const signals = recentSignals(input.signals ?? [], now);
  const capacity = reportedCapacityLevel(signals, input.caregiverCapacityAssessment);
  const latestCapacitySignal = [...signals]
    .filter((signal) => signal.source === "caregiver_report" && (signal.kind === "capacity_check_in" || signal.kind === "recovery_reported"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const latestBurdenSignal = [...signals]
    .filter((signal) => signal.kind === "burden_source_reported" && signal.source === "caregiver_report" && (signal.data.intensity === "moderate" || signal.data.intensity === "high"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  // Only an explicit normal-capacity or recovery report clears an older burden
  // report. An unknown check-in neither creates nor clears a burden signal.
  const recoveryClearingSignal = [...signals]
    .filter((signal) =>
      signal.source === "caregiver_report" &&
      signal.kind === "recovery_reported" &&
      signal.data.capacity === "normal"
    )
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const assessedNormalCapacityAt = (
    ["some", "available"].includes(String(input.caregiverCapacityAssessment?.dimensions?.available_time?.latest_value)) &&
    typeof input.caregiverCapacityAssessment?.dimensions?.available_time?.occurred_at === "string"
  ) ? Date.parse(input.caregiverCapacityAssessment.dimensions.available_time.occurred_at) : Number.NaN;
  const legacyClearingSignal = input.caregiverCapacityAssessment ? null : [...signals]
    .filter((signal) =>
      signal.source === "caregiver_report" &&
      signal.kind === "capacity_check_in" &&
      signal.data.capacity === "normal"
    )
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const clearingTimes = [
    recoveryClearingSignal ? Date.parse(recoveryClearingSignal.occurredAt) : Number.NaN,
    legacyClearingSignal ? Date.parse(legacyClearingSignal.occurredAt) : Number.NaN,
    assessedNormalCapacityAt,
  ].filter(Number.isFinite);
  const latestClearingAt = clearingTimes.length ? Math.max(...clearingTimes) : Number.NaN;
  const hasRecentBurdenReport = Boolean(
    latestBurdenSignal &&
    (!Number.isFinite(latestClearingAt) || Date.parse(latestBurdenSignal.occurredAt) > latestClearingAt)
  );
  const caregiverNeedsUnderstanding = Boolean(
    ["some_questions", "uncertain", "needs_explanation"].includes(
      String(input.caregiverCapacityAssessment
        ? input.caregiverCapacityAssessment.dimensions?.condition_understanding?.latest_value
        : latestCapacitySignal?.data.condition_understanding)
    ) ||
    ["uncertain", "low"].includes(
      String(input.caregiverCapacityAssessment
        ? input.caregiverCapacityAssessment.dimensions?.care_confidence?.latest_value
        : latestCapacitySignal?.data.care_confidence)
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
