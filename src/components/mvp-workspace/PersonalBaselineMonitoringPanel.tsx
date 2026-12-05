"use client";

import { useEffect, useState } from "react";
import { getJSON } from "@/api/client";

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
  baseline: { level: string | null; label: string | null; provisional: boolean; evidence_ids: string[] } | null;
  current: {
    assistance_required: string | null; assistance_required_label: string | null;
    demonstrated_ability: string | null; demonstrated_ability_label: string | null;
    assistance_received: string | null; assistance_received_label: string | null;
    observed_at: string; evidence_ids: string[];
  } | null;
  change: string; evidence_ids: string[]; reporters: string[];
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
  { id: "physical", title: "Physical condition and symptoms", description: "Pain, sleep, appetite, energy and other reported physical changes." },
  { id: "cognitive", title: "Cognition and memory", description: "Memory, recognition, orientation and communication." },
  { id: "mood", title: "Mood, emotions and behaviour", description: "Mood, agitation, anxiety, withdrawal and familiar behaviour." },
  { id: "mobility", title: "Mobility and physical abilities", description: "Walking, balance, falls, transfers and movement." },
  { id: "daily", title: "Daily functioning and independence", description: "Personal care, dressing, eating and familiar daily activities." },
  { id: "treatment", title: "Treatment and health changes", description: "Medication, treatment, diagnoses and healthcare events." },
  { id: "lived", title: "Routines and lived experience", description: "Relationships, interests, activities and the person's environment." },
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
  if (!start || !end) return "Comparison dates are incomplete";
  const left = new Date(start);
  const right = new Date(end);
  if (Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return "Comparison dates are unavailable";
  return `${left.toLocaleDateString()} – ${right.toLocaleDateString()}`;
}

function readableState(value?: string | null): string {
  if (!value?.trim()) return "Not recorded";
  return value.trim().slice(0, 180);
}

function frequencyLabel(row: ChangeRow): string {
  const covered = row.baseline_coverage_status === "covered" && row.current_coverage_status === "covered";
  if (!covered) {
    return "Observation coverage is incomplete or unknown · " + (row.evidence_ids?.length ?? 0) + " linked source records";
  }
  if (row.previous_count != null && row.current_count != null) {
    return "Previously " + row.previous_count + ", now " + row.current_count + " observations";
  }
  return (row.evidence_ids?.length ?? 0) + " linked source records";
}

function timeBasisLabel(value?: string | null): string {
  const normalized = (value ?? "").toLowerCase();
  if (normalized.includes("server_recorded_at") || normalized.includes("entry_time_defaulted")) {
    return "Event time was not supplied; entry time is shown";
  }
  if (normalized.includes("observed_at_from_source_assertions")) {
    return "Based on observation times recorded with reports";
  }
  return "Based on saved source time information";
}

function changeStatusLabel(row: ChangeRow): string {
  if (row.significance_verdict === "insufficient_evidence") return "Needs more information";
  if (row.baseline_coverage_status !== "covered" || row.current_coverage_status !== "covered") {
    return "Comparison coverage is incomplete";
  }
  return row.confirmation_status === "confirmed" ? "Caregiver confirmed" : "Recorded comparison";
}

function coverageLabel(row: BaselineRow): string {
  if (row.coverage_status === "covered" && row.history_completeness === "complete") {
    return "Recorded history covers this comparison period";
  }
  if (row.coverage_status === "unknown") return "Observation coverage is unknown";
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
        if (active) setError("Personal baseline comparisons could not be loaded. Your saved care information has not been changed.");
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
        if (active) setFunctionalError("Daily functioning information could not be loaded. Your saved care information has not been changed.");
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
  if (loading) return <section className="lcr-record-section" aria-label="Personal baseline monitoring"><h2>Personal baseline</h2><p role="status">Loading saved comparisons…</p></section>;
  if (error) return (
    <section className="lcr-record-section" aria-label="Personal baseline monitoring">
      <h2>Personal baseline</h2>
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
        <h2 id="personal-baseline-heading">Monitoring against personal baseline</h2>
        <p>These comparisons use this person's saved care history. Missing observations are not treated as proof that nothing changed.</p>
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
                <p className="personal-baseline-monitoring__unknown">No comparable baseline is available in the saved record yet. This does not mean the person's condition is unchanged.</p>
              ) : (
                <ul>
                  {domainBaselines.map((row) => (
                    <li key={row.id}>
                      <strong>{row.subject_type.replace(/^assertion:/, "").replace(/[._]/g, " ")}</strong>
                      <span>{row.event_count ?? 0} historical observations · {coverageLabel(row)}</span>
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
                        <span>Comparison period: {dateRange(row.comparison_window_start, row.comparison_window_end)} · {timeBasisLabel(row.time_provenance)}</span>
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
          <h3 id="unclassified-monitoring-heading">Other recorded monitoring information</h3>
          <p>These saved records do not yet map safely to one of the seven monitoring dimensions. They remain visible here rather than being assigned to a guessed category.</p>
          <ul>
            {baselines.filter((row) => dimensionsForRow(row).length === 0).map((row) => (
              <li key={row.id}>
                <strong>{row.subject_type.replace(/^assertion:/, "").replace(/[._]/g, " ")}</strong>
                <span>{row.event_count ?? 0} historical observations · {coverageLabel(row)}</span>
                <span>{dateRange(row.window_start, row.window_end)}</span>
              </li>
            ))}
            {changes.filter((row) => dimensionsForRow(row).length === 0).map((row) => (
              <li key={row.id}>
                <strong>{readableState(row.previous_state)} → {readableState(row.current_state)}</strong>
                <span>{row.subject_type.replace(/^assertion:/, "").replace(/[._]/g, " ")} · {changeStatusLabel(row)} · {frequencyLabel(row)}</span>
                <span>{dateRange(row.comparison_window_start, row.comparison_window_end)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {followUpChanges.length > 0 && (
        <div className="personal-baseline-monitoring__follow-up">
          <h3>Changes that may need follow-up</h3>
          <ul>
            {followUpChanges.map((row) => (
              <li key={row.id}>
                <strong>{readableState(row.current_state)}</strong>
                <span>{row.subject_type.replace(/^assertion:/, "").replace(/[._]/g, " ")} · {row.evidence_ids?.length ?? 0} linked source records</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <section className="personal-baseline-monitoring__functional" aria-labelledby="functional-independence-heading">
        <h3 id="functional-independence-heading">Daily functioning and independence</h3>
        <p>These observations describe the help recorded for everyday activities. They do not represent a complete assessment of what the person can do.</p>
        {functionalLoading ? (
          <p role="status">Loading recorded daily functioning…</p>
        ) : functionalError ? (
          <p role="alert">{functionalError}</p>
        ) : (functionalData?.profiles.length ?? 0) > 0 ? (
          <ul>
            {functionalData!.profiles.map((profile) => (
              <li key={profile.activity}>
                <strong>{profile.activity_label}</strong>
                <span>
                  Earlier recorded level: {profile.baseline?.label ?? "Not established"} ·
                  Current recorded level: {profile.current?.assistance_required_label ?? profile.current?.demonstrated_ability_label ?? "Not recorded"}
                </span>
                {profile.current?.assistance_received_label && <span>Help actually provided: {profile.current.assistance_received_label}</span>}
                <span>
                  {profile.change === "increased_assistance" ? "More assistance recorded than in the earliest available observation"
                    : profile.change === "reduced_assistance" ? "Less assistance recorded than in the earliest available observation"
                    : profile.change === "no_change_observed" ? "Same assistance level in the available observations"
                    : "Not enough comparable history to describe a change"}
                  {" · "}{profile.evidence_ids.length} source record(s)
                </span>
                {profile.baseline?.provisional && <span>The earlier level is a provisional reference from the first available observation, not a verified long-term baseline.</span>}
                {profile.preserved_ability_observed && <span>Some independent ability is still documented for this activity.</span>}
                {profile.potential_support_gap === "potential_support_gap" && <span>Recorded assistance may be less than the assistance required. A caregiver should review this.</span>}
                {profile.review_flags?.map((flag) => <span key={flag.type}>{flag.message}</span>)}
                {profile.reporters.length > 0 && <span>Observed/reported by: {profile.reporters.join(", ")}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="personal-baseline-monitoring__unknown">
            {functionalData?.overall_interpretation.statement ?? "There are no structured assistance observations available yet. This does not mean the person is independent or dependent."}
          </p>
        )}
        <p className="personal-baseline-monitoring__note">
          Missing observations are unknown, not evidence of decline or improvement. Help provided and the person's demonstrated ability are tracked separately. Context alongside an observation does not prove its cause.
        </p>
      </section>
      {data.changes_truncated && (
        <p role="note">This overview includes a limited recent set of comparisons. Earlier changes remain available in Care history.</p>
      )}
      {knownDomains.size === 0 && (
        <p>No personal baseline comparisons are available yet. SolenOS needs eligible, time-bound care history before it can establish a reliable comparison. This is not evidence that no change has occurred.</p>
      )}
      <p className="personal-baseline-monitoring__note">A recorded change is not a diagnosis. Dates show the comparison window and available source-time basis; they do not prove the exact time a change began. Sudden or gradual timing is only stated when the source explicitly describes it. Sudden or severe symptoms may need prompt professional or emergency assessment regardless of how much history is available.</p>
    </section>
  );
}
