"use client";

import { useEffect, useState } from "react";
import { getJSON } from "@/api/client";

type BaselineRow = {
  id: string;
  subject_type: string;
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
  time_provenance?: string | null;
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

function dimensionFor(subjectType: string): DimensionId | null {
  const value = subjectType.toLowerCase().replace(/^assertion:/, "").replace(/[^a-z0-9]+/g, " ");
  const has = (...terms: string[]) => terms.some((term) => value.includes(term));
  if (has("memory", "cognitive", "confusion", "orientation", "recognition", "communication", "forget")) return "cognitive";
  if (has("mood", "behavio", "anxiety", "agitation", "emotion", "withdraw", "restless")) return "mood";
  if (has("mobility", "walking", "walk", "balance", "fall", "gait", "transfer", "stairs")) return "mobility";
  if (has("daily_function", "independence", "bathing", "dressing", "toileting", "hygiene", "assistance", "adl")) return "daily";
  if (has("medication", "treatment", "diagnosis", "hospital", "therapy", "dose", "prescription")) return "treatment";
  if (has("routine", "social", "relationship", "activity", "environment", "participation", "preference", "interest")) return "lived";
  if (has("physical", "symptom", "pain", "sleep", "appetite", "fatigue", "breathing", "nutrition", "eating")) return "physical";
  return null;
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
    void load();
    const refresh = () => { void load(); };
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
  const knownDomains = new Set<DimensionId>();
  const followUpChanges = changes.filter((row) => row.attention_candidate === true || row.follow_up_candidate === true);

  return (
    <section className="lcr-record-section personal-baseline-monitoring" aria-labelledby="personal-baseline-heading">
      <div>
        <h2 id="personal-baseline-heading">Monitoring against personal baseline</h2>
        <p>These comparisons use this person's saved care history. Missing observations are not treated as proof that nothing changed.</p>
      </div>
      <div className="personal-baseline-monitoring__dimensions">
        {DIMENSIONS.map((dimension) => {
          const domainBaselines = baselines.filter((row) => dimensionFor(row.subject_type) === dimension.id);
          const domainChanges = changes.filter((row) => dimensionFor(row.subject_type) === dimension.id);
          if (domainBaselines.length || domainChanges.length) knownDomains.add(dimension.id);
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
