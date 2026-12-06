"use client";

import { useEffect, useState } from "react";
import { getJSON } from "@/api/client";
import { caregiverStatusLabel } from "@/lib/caregiver-language";

type BaselineRow = {
  id: string;
  subject_type: string;
  monitoring_dimensions?: string[];
  window_start?: string | null;
  window_end?: string | null;
  event_count?: number;
  coverage_status?: string | null;
  history_completeness?: string | null;
  evidence_ids?: string[];
  is_active?: boolean;
};

type ChangeRow = {
  id: string;
  subject_type: string;
  monitoring_dimensions?: string[];
  previous_state?: string | null;
  current_state?: string | null;
  previous_count?: number | null;
  current_count?: number | null;
  baseline_coverage_status?: string | null;
  current_coverage_status?: string | null;
  baseline_coverage_fraction?: number | null;
  current_coverage_fraction?: number | null;
  time_provenance?: string | null;
  persistence_days?: number | null;
  is_persistent?: boolean | null;
  related_observation_count?: number | null;
  first_observed_at?: string | null;
  last_observed_at?: string | null;
  reported_timing?: "sudden" | "gradual" | "intermittent" | "recurring" | "persistent" | "unknown" | null;
  change_type?: string | null;
  change_direction?: string | null;
  significance_verdict?: string | null;
  confirmation_status?: string | null;
  comparison_window_start?: string | null;
  comparison_window_end?: string | null;
  evidence_ids?: string[];
  attention_candidate?: boolean;
  follow_up_candidate?: boolean;
  is_active?: boolean;
};

type ComparisonResponse = {
  as_of?: string;
  baselines?: BaselineRow[];
  changes?: ChangeRow[];
  changes_truncated?: boolean;
  read_only?: boolean;
};

type FunctionalProfile = {
  activity: string; activity_label: string; observation_count: number; distinct_source_count: number;
  baseline: { level: string | null; label: string | null; measure?: string; provisional: boolean; evidence_ids: string[] } | null;
  current: {
    assistance_required: string | null; assistance_required_label: string | null;
    demonstrated_ability: string | null; demonstrated_ability_label: string | null;
    assistance_received: string | null; assistance_received_label: string | null;
    measure?: string; observed_at: string; evidence_ids: string[];
  } | null;
  latest_help_received?: {
    level: string; label: string; observed_at: string; evidence_id: string;
    observer_label: string | null; same_observation_as_current_ability: boolean;
  } | null;
  change: string; change_basis?: string; evidence_ids: string[]; reporters: string[];
  recorded_by_caregiver_ids?: string[]; preserved_ability_observed?: boolean;
  potential_support_gap?: string | null;
  review_flags?: Array<{ type: string; message: string; clinical_urgency: string }>;
  context_observed: Array<Record<string, string>>; limitations: string[];
};
type FunctionalResponse = {
  profiles: FunctionalProfile[]; truncated: boolean;
  overall_interpretation: { status: string; statement: string; unobserved_activities_are_unknown: boolean };
  limitations: string[];
};

const DIMENSIONS = [
  { id: "physical", title: "Health and how the person feels", description: "Pain, sleep, appetite, energy and other changes people have noticed." },
  { id: "cognitive", title: "Memory and communication", description: "Memory, recognizing people and places, knowing where they are, and talking with others." },
  { id: "mood", title: "Mood and behaviour", description: "Mood, restlessness, worry, pulling away from others and familiar habits." },
  { id: "mobility", title: "Walking and movement", description: "Walking, balance, falls, getting in and out of chairs or bed, and moving around." },
  { id: "daily", title: "Everyday activities", description: "Washing, dressing, eating and other familiar daily activities." },
  { id: "treatment", title: "Medicines and health care", description: "Medicines, changes in care, health conditions mentioned and visits to healthcare professionals." },
  { id: "lived", title: "Routines, relationships and interests", description: "Relationships, interests, activities and the places where the person spends time." },
] as const;

type DimensionId = (typeof DIMENSIONS)[number]["id"];

const CANONICAL_DIMENSION_IDS: Record<string, DimensionId> = {
  physical_condition: "physical",
  cognitive_memory: "cognitive",
  mood_behaviour: "mood",
  mobility: "mobility",
  daily_function_independence: "daily",
  treatment_health: "treatment",
  lived_experience: "lived",
};

function dimensionFor(subjectType: string): DimensionId | null {
  const value = subjectType.toLowerCase().replace(/^assertion:/, "").replace(/[^a-z0-9]+/g, " ");
  const has = (...terms: string[]) => terms.some((term) => value.includes(term));
  if (has("memory", "cognitive", "confusion", "orientation", "recognition", "communication", "forget")) return "cognitive";
  if (has("mood", "behavio", "anxiety", "agitation", "emotion", "withdraw", "restless")) return "mood";
  if (has("mobility", "walking", "walk", "balance", "fall", "gait", "transfer", "stairs")) return "mobility";
  if (has("daily_function", "independence", "bathing", "dressing", "toileting", "hygiene", "assistance", "adl")) return "daily";
  if (has("medication", "treatment", "diagnosis", "hospital", "therapy", "dose", "prescription")) return "treatment";
  if (has("lived_experience", "routine", "social", "relationship", "activity", "environment", "participation", "preference", "interest")) return "lived";
  if (has("physical", "symptom", "pain", "sleep", "appetite", "fatigue", "breathing", "nutrition", "eating")) return "physical";
  return null;
}

function subjectLabel(row: { subject_type: string; monitoring_dimensions?: string[] }): string {
  const labels = dimensionsForRow(row).map((id) => DIMENSIONS.find((dimension) => dimension.id === id)?.title).filter(Boolean);
  return labels.length ? labels.join(", ") : "Other care detail";
}

function dimensionsForRow(row: { subject_type: string; monitoring_dimensions?: string[] }): DimensionId[] {
  // An explicit empty array from the backend means "unclassified". Only older
  // responses without this field may use the legacy client-side alias map.
  if (Array.isArray(row.monitoring_dimensions)) {
    return [...new Set(row.monitoring_dimensions
      .map((value) => CANONICAL_DIMENSION_IDS[value])
      .filter((value): value is DimensionId => Boolean(value)))];
  }
  const legacy = dimensionFor(row.subject_type);
  return legacy ? [legacy] : [];
}

function dateRange(start?: string | null, end?: string | null): string {
  if (!start || !end) return "A start or end date is missing";
  const left = new Date(start);
  const right = new Date(end);
  if (Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return "Dates are not available";
  return `${left.toLocaleDateString()} – ${right.toLocaleDateString()}`;
}

function readableState(value?: string | null): string {
  if (!value?.trim()) return "Not recorded";
  const text = value.trim();
  const knownLabel = caregiverStatusLabel(text);
  if (knownLabel) return knownLabel;
  if (text.includes("_") || text.includes("{") || text.includes("}")) return "Not clearly described";
  return text.slice(0, 180);
}

function functionalMeasureLabel(value?: string): string {
  if (value === "assistance_required") return "Help needed";
  if (value === "demonstrated_ability") return "Ability described";
  if (value === "assistance_received") return "Help received";
  return "Measure not clear";
}

function functionalChangeLabel(profile: FunctionalProfile): string {
  if (profile.change_basis === "not_comparable") {
    return "These notes describe different things, so we cannot compare them fairly";
  }
  if (profile.change === "increased_assistance") return "More help was noted than in the earliest note we have";
  if (profile.change === "reduced_assistance") return "Less help was noted than in the earliest note we have";
  if (profile.change === "no_change_observed") return "The notes show the same level of help";
  if (profile.change === "variable_assistance") return "The amount of help varied between reports";
  return "There are not enough similar notes to tell whether the level of help changed";
}

function frequencyLabel(row: ChangeRow): string {
  const covered = row.baseline_coverage_status === "covered" && row.current_coverage_status === "covered";
  if (!covered) {
    return "We cannot tell how complete the information is for this time period · " + (row.evidence_ids?.length ?? 0) + " related notes or measurements";
  }
  if (row.previous_count != null && row.current_count != null) {
    return "Earlier reports: " + row.previous_count + " · More recent reports: " + row.current_count;
  }
  return (row.evidence_ids?.length ?? 0) + " related notes or measurements";
}

function observationSpanLabel(row: ChangeRow): string {
  const count = row.related_observation_count;
  const countLabel = count == null
    ? "The number of related reports or measurements is not available"
    : count === 1
      ? "1 related report or measurement"
      : count + " related reports or measurements";
  const first = row.first_observed_at ? new Date(row.first_observed_at) : null;
  const last = row.last_observed_at ? new Date(row.last_observed_at) : null;
  const validFirst = first && !Number.isNaN(first.getTime()) ? first : null;
  const validLast = last && !Number.isNaN(last.getTime()) ? last : null;
  if (!validFirst || !validLast) return countLabel + " · dates for these reports are not available";
  const firstLabel = validFirst.toLocaleDateString();
  const lastLabel = validLast.toLocaleDateString();
  const span = firstLabel === lastLabel
    ? "dated on " + firstLabel
    : "dated from " + firstLabel + " to " + lastLabel;
  return countLabel + " · " + span;
}

function reportedTimingLabel(value?: ChangeRow["reported_timing"]): string | null {
  switch (value) {
    case "sudden": return "The notes describe this change as sudden";
    case "gradual": return "The notes describe this change as gradual";
    case "intermittent": return "The notes describe this as happening on and off";
    case "recurring": return "The notes describe this as recurring";
    case "persistent": return "The notes describe this as ongoing";
    default: return null;
  }
}

function timeBasisLabel(value?: string | null): string {
  const normalized = (value ?? "").toLowerCase();
  if (normalized.includes("server_recorded_at") || normalized.includes("entry_time_defaulted")) {
    return "The date this note was added is shown. The date it happened was not provided.";
  }
  if (normalized.includes("observed_at_from_source_assertions")) {
    return "Based on the dates recorded with the reports";
  }
  return "Based on dates saved with the original notes";
}

function changeStatusLabel(row: ChangeRow): string {
  if (row.significance_verdict === "insufficient_evidence") return "Needs more information";
  if (row.baseline_coverage_status !== "covered" || row.current_coverage_status !== "covered") {
    return "There is not enough information for a fair comparison";
  }
  return row.confirmation_status === "confirmed" ? "You confirmed this change" : "Compared with earlier notes";
}

function coverageLabel(row: BaselineRow): string {
  if (row.coverage_status === "covered" && row.history_completeness === "complete") {
    return "Saved notes cover this time period";
  }
  if (row.coverage_status === "unknown") return "We cannot tell how complete the notes are for this time period";
  return "Earlier information may be incomplete";
}

/**
 * Read-only view of persisted backend baselines and changes. This component
 * never derives clinical findings in the browser and never writes to the LCR.
 */
export function PersonalBaselineMonitoringPanel({ personId }: { personId: string }) {
  const [data, setData] = useState<ComparisonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [functionalData, setFunctionalData] = useState<FunctionalResponse | null>(null);
  const [functionalLoading, setFunctionalLoading] = useState(true);
  const [functionalError, setFunctionalError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!personId) {
        if (active) {
          setData(null);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      setError("");
      try {
        const result = await getJSON(
          `/change/baselines/${encodeURIComponent(personId)}/comparison`,
        ) as ComparisonResponse;
        if (!active) return;
        if (!result || !Array.isArray(result.baselines) || !Array.isArray(result.changes)) {
          throw new Error("Unexpected baseline comparison response");
        }
        setData(result);
      } catch {
        if (active) setError("We couldn’t load these comparisons. Your saved care information has not changed.");
      } finally {
        if (active) setLoading(false);
      }
    };
    const loadFunctional = async () => {
      setFunctionalLoading(true);
      setFunctionalError("");
      try {
        const result = await getJSON(
          `/change/functional-independence/${encodeURIComponent(personId)}`,
        ) as FunctionalResponse;
        if (!active) return;
        if (!result || !Array.isArray(result.profiles) || !result.overall_interpretation) {
          throw new Error("Unexpected functional independence response");
        }
        setFunctionalData(result);
      } catch {
        if (active) setFunctionalError("We couldn’t load notes about everyday activities. Your saved care information has not changed.");
      } finally {
        if (active) setFunctionalLoading(false);
      }
    };
    void load();
    void loadFunctional();
    const refresh = () => { void load(); void loadFunctional(); };
    window.addEventListener("careRecordUpdated", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("careRecordUpdated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [personId]);

  if (!personId) return null;
  if (loading) return <section className="lcr-record-section" aria-label="Changes from what is usual"><h2>What is usual for this person</h2><p role="status">Looking at earlier and recent care notes…</p></section>;
  if (error) return (
    <section className="lcr-record-section" aria-label="Changes from what is usual">
      <h2>What is usual for this person</h2>
      <p role="alert">{error}</p>
    </section>
  );
  if (!data) return null;

  const baselines = (data.baselines ?? []).filter((row) => row.is_active === true);
  const changes = (data.changes ?? []).filter((row) => row.is_active === true);
  const followUpChanges = changes.filter((row) => row.attention_candidate === true || row.follow_up_candidate === true);

  return (
    <section className="lcr-record-section personal-baseline-monitoring" aria-labelledby="personal-baseline-heading">
      <div>
        <h2 id="personal-baseline-heading">Changes from what is usual</h2>
        <p>These comparisons use the care notes saved for this person. Missing notes do not mean that nothing has changed.</p>
      </div>
      <div className="personal-baseline-monitoring__dimensions">
        {DIMENSIONS.map((dimension) => {
          const domainBaselines = baselines.filter((row) => dimensionsForRow(row).includes(dimension.id));
          const domainChanges = changes.filter((row) => dimensionsForRow(row).includes(dimension.id));
          return (
            <article className="personal-baseline-monitoring__dimension" key={dimension.id}>
              <h3>{dimension.title}</h3>
              <p>{dimension.description}</p>
              {domainBaselines.length === 0 ? (
                <p className="personal-baseline-monitoring__unknown">There are not enough earlier notes to compare with yet. This does not mean nothing has changed.</p>
              ) : (
                <ul>
                  {domainBaselines.map((row) => (
                    <li key={row.id}>
                      <strong>{subjectLabel(row)}</strong>
                      <span>{row.event_count ?? 0} earlier reports · {coverageLabel(row)}</span>
                      <span>{dateRange(row.window_start, row.window_end)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {domainChanges.length > 0 && (
                <div className="personal-baseline-monitoring__changes">
                  <h4>Recorded changes</h4>
                  <ul>
                    {domainChanges.map((row) => (
                      <li key={row.id}>
                        <strong>{readableState(row.previous_state)} → {readableState(row.current_state)}</strong>
                        <span>{changeStatusLabel(row)} · {frequencyLabel(row)}</span>
                        <span>{observationSpanLabel(row)}</span>
                        {reportedTimingLabel(row.reported_timing) && <span>{reportedTimingLabel(row.reported_timing)}</span>}
                        <span>Time covered: {dateRange(row.comparison_window_start, row.comparison_window_end)} · {timeBasisLabel(row.time_provenance)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {(baselines.some((row) => dimensionsForRow(row).length === 0) || changes.some((row) => dimensionsForRow(row).length === 0)) && (
        <section className="personal-baseline-monitoring__unclassified" aria-labelledby="unclassified-monitoring-heading">
          <h3 id="unclassified-monitoring-heading">Other care information</h3>
          <p>Some details do not fit the sections above. We have kept them here instead of guessing where they belong.</p>
          <ul>
            {baselines.filter((row) => dimensionsForRow(row).length === 0).map((row) => (
              <li key={row.id}>
                <strong>{subjectLabel(row)}</strong>
                <span>{row.event_count ?? 0} earlier reports · {coverageLabel(row)}</span>
                <span>{dateRange(row.window_start, row.window_end)}</span>
              </li>
            ))}
            {changes.filter((row) => dimensionsForRow(row).length === 0).map((row) => (
              <li key={row.id}>
                <strong>{readableState(row.previous_state)} → {readableState(row.current_state)}</strong>
                <span>{subjectLabel(row)} · {changeStatusLabel(row)} · {frequencyLabel(row)}</span>
                <span>{observationSpanLabel(row)}</span>
                {reportedTimingLabel(row.reported_timing) && <span>{reportedTimingLabel(row.reported_timing)}</span>}
                <span>{dateRange(row.comparison_window_start, row.comparison_window_end)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {followUpChanges.length > 0 && (
        <div className="personal-baseline-monitoring__follow-up">
          <h3>Changes that may need another look</h3>
          <ul>
            {followUpChanges.map((row) => (
              <li key={row.id}>
                <strong>{readableState(row.current_state)}</strong>
                <span>{subjectLabel(row)} · {row.evidence_ids?.length ?? 0} related notes or measurements</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <section className="personal-baseline-monitoring__functional" aria-labelledby="functional-independence-heading">
        <h3 id="functional-independence-heading">Everyday activities and the help needed</h3>
        <p>These notes show what the person could do, what help was needed and what help was given. They do not show everything about the person's everyday life.</p>
        {functionalLoading ? (
          <p role="status">Loading notes about everyday activities…</p>
        ) : functionalError ? (
          <p role="alert">{functionalError}</p>
        ) : (functionalData?.profiles.length ?? 0) > 0 ? (
          <ul>
            {functionalData!.profiles.map((profile) => (
              <li key={profile.activity}>
                <strong>{profile.activity_label}</strong>
                <span>
                  Earlier record ({functionalMeasureLabel(profile.baseline?.measure)}): {profile.baseline?.label ?? "Not enough information"} ·
                  Latest record ({functionalMeasureLabel(profile.current?.measure ?? (profile.latest_help_received ? "assistance_received" : undefined))}): {profile.current?.assistance_required_label ?? profile.current?.demonstrated_ability_label ?? (profile.latest_help_received ? "Help was recorded as given; ability was not recorded" : "Not recorded")}
                </span>
                {profile.current?.assistance_received_label && <span>Help actually provided in this same observation: {profile.current.assistance_received_label}</span>}
                {profile.latest_help_received && profile.current && !profile.latest_help_received.same_observation_as_current_ability && (
                  <span>
                    Help recorded as given separately: {profile.latest_help_received.label} · {profile.latest_help_received.observed_at}.
                    This does not establish how much help was needed or what the person could do independently.
                  </span>
                )}
                {profile.latest_help_received && !profile.current && (
                  <span>
                    Help recorded as given: {profile.latest_help_received.label} · {profile.latest_help_received.observed_at}.
                    We know help was given, but this note does not tell us how much help was needed or what the person could do independently.
                  </span>
                )}
                <span>
                  {functionalChangeLabel(profile)}
                  {" · "}{profile.evidence_ids.length} related notes or measurements
                </span>
                {profile.baseline?.provisional && <span>The earlier level comes from the first note we have. It may not show what was usual over a longer time.</span>}
                {profile.preserved_ability_observed && <span>A note records that the person completed this activity independently or with difficulty, without another person helping.</span>}
                {profile.potential_support_gap === "potential_support_gap" && <span>The notes may show that the help being given is less than the help needed. Please review this.</span>}
                {profile.review_flags?.map((flag) => <span key={flag.type}>{flag.message}</span>)}
                {profile.reporters.length > 0 && <span>Shared by: {profile.reporters.join(", ")}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="personal-baseline-monitoring__unknown">
            {functionalData?.overall_interpretation.statement ?? "There are not enough notes yet to tell how much help the person needs with everyday activities."}
          </p>
        )}
        <p className="personal-baseline-monitoring__note">
          Missing notes do not tell us whether the person has improved or declined. We keep track of the help given separately from what the person can do. A note about what happened at the same time does not prove what caused it.
        </p>
      </section>
      {data.changes_truncated && (
        <p role="note">This view shows only some recent comparisons. Earlier changes are in Care history.</p>
      )}
      <p className="personal-baseline-monitoring__note">A recorded change is not a diagnosis. The dates show the time covered by the notes we have; they do not prove exactly when a change began. We only describe a change as sudden or gradual when the notes say so. Sudden or severe symptoms may need prompt medical or emergency help, even when there are few earlier notes.</p>
    </section>
  );
}
