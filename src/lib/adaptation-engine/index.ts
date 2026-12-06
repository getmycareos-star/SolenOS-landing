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
    return Number.isFinite(timestamp) && timestamp <= now + DAY && now - timestamp <= MAX_SIGNAL_AGE_DAYS * DAY;
  });
}

function reportedCapacityLevel(signals: readonly AdaptationSignal[]): "normal" | "limited" | "very_limited" | null {
  const latest = [...signals]
    .filter((signal) => signal.source === "caregiver_report" && (signal.kind === "capacity_check_in" || signal.kind === "recovery_reported"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  if (!latest) return null;
  const value = latest.data.capacity;
  if (value === "very_limited" || value === "limited" || value === "normal") return value;
  if (latest.kind === "recovery_reported") return "normal";
  return null;
}

export function buildAdaptationPolicy(input: {
  preferences?: AdaptationPreferences;
  signals?: readonly AdaptationSignal[];
  loadFirstMode?: boolean;
  sleepRiskScore?: number;
  now?: number;
}): AdaptationPolicy {
  const now = input.now ?? Date.now();
  const preferences = input.preferences ?? {};
  const signals = recentSignals(input.signals ?? [], now);
  const capacity = reportedCapacityLevel(signals);
  const latestCapacitySignal = [...signals]
    .filter((signal) => signal.kind === "capacity_check_in" || signal.kind === "recovery_reported")
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  const latestBurdenSignal = [...signals]
    .filter((signal) => signal.kind === "burden_source_reported" && signal.source === "caregiver_report" && (signal.data.intensity === "moderate" || signal.data.intensity === "high"))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
  // A later explicit capacity check-in or recovery report supersedes an older
  // burden report. A single difficult week must not lock the interface into
  // reduced mode indefinitely.
  const latestCapacityExplicitlyClearsBurden = Boolean(
    latestCapacitySignal &&
    (latestCapacitySignal.kind === "recovery_reported" || latestCapacitySignal.data.capacity === "normal")
  );
  const hasRecentBurdenReport = Boolean(
    latestBurdenSignal &&
    (!latestCapacityExplicitlyClearsBurden ||
      Date.parse(latestBurdenSignal.occurredAt) > Date.parse(latestCapacitySignal!.occurredAt))
  );
  const explicitMinimal = capacity === "very_limited";
  const simplified = capacity === "limited" || input.loadFirstMode === true ||
    (input.sleepRiskScore ?? 0) >= 65 || hasRecentBurdenReport;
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
    ...(input.loadFirstMode ? ["current_interaction_load_signal"] : []),
    ...((input.sleepRiskScore ?? 0) >= 65 ? ["sleep_disruption_signal"] : []),
  ];
  return {
    level,
    maxNonCriticalActions: level === "minimal" ? 1 : level === "simplified" ? 2 : 4,
    responseLength,
    interactionDensity,
    askOneQuestionAtATime: level !== "standard",
    deferNonUrgentEducation: level !== "standard",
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
