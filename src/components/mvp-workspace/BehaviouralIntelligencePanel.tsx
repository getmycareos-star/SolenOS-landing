"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Info, RefreshCw } from "lucide-react";
import { getPersonId } from "@/api/client";
import { getBehaviouralIntelligence, type BehaviouralIntelligence } from "@/api/change-intelligence";

const CATEGORY_LABELS: Record<string, string> = {
  agitation: "Agitation",
  anxiety_fear: "Anxiety or fear",
  distress: "Distress",
  confusion_disorientation: "Confusion or disorientation",
  wandering: "Wandering",
  restlessness: "Restlessness",
  sleep_behaviour: "Sleep-related changes",
  repetitive_questions: "Repeated questions",
  social_withdrawal_or_change: "Social withdrawal or change",
  personal_care_resistance: "Personal care difficulties",
  unusual_behaviour: "Unusual or out-of-character behaviour",
};

function label(value: string): string {
  return CATEGORY_LABELS[value] ?? value.replaceAll("_", " ");
}

const CONTEXT_LABELS: Record<string, string> = {
  preceding_activity: "What happened just before",
  environment: "Environment",
  noise: "Noise",
  lighting: "Lighting",
  temperature: "Temperature",
  location: "Location",
  people_present: "People present",
  caregiver_approach: "Caregiver approach",
  communication: "Communication",
  routine_change: "Routine change",
  time_of_day: "Time of day",
  possible_discomfort: "Possible discomfort",
  intervention: "Intervention tried",
  response: "Reported response",
  outcome: "Reported outcome",
  duration: "Duration",
  intensity: "Intensity",
  caregiver_impact: "Caregiver impact",
  supervision_requirement: "Supervision needs",
  care_task_difficulty: "Difficulty providing care",
};

function contextLabel(value: string): string {
  return CONTEXT_LABELS[value] ?? value.replaceAll("_", " ");
}

function dateLabel(value?: string | null): string {
  if (!value) return "Date not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Date not recorded" : parsed.toLocaleDateString();
}

/** Read-only view of source-grounded behavioural findings and CIDE review candidates. */
export function BehaviouralIntelligencePanel({ personId }: { personId: string }) {
  const activePerson = useRef(personId);
  activePerson.current = personId;
  const [data, setData] = useState<BehaviouralIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (manual = false) => {
    const requestedPerson = personId;
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await getBehaviouralIntelligence(requestedPerson);
      if (activePerson.current !== requestedPerson || getPersonId() !== requestedPerson) return;
      setData(result);
    } catch {
      if (activePerson.current === requestedPerson) {
        setError("Behavioural information could not be loaded. Your saved care information has not been changed.");
      }
    } finally {
      if (activePerson.current === requestedPerson) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [personId]);

  useEffect(() => {
    void load();
    const refresh = () => void load(true);
    window.addEventListener("careRecordUpdated", refresh);
    return () => window.removeEventListener("careRecordUpdated", refresh);
  }, [load]);

  if (!personId) return null;
  if (loading && !data) return <section className="behavioural-intelligence-panel" aria-label="Behaviour patterns"><p role="status">Reviewing recorded behaviour…</p></section>;

  const assessment = data?.cide_assessment;
  const candidates = assessment?.decision_candidates ?? [];
  const findings = data?.behavioural_findings ?? [];
  const associations = data?.suspected_context_associations ?? [];
  const interventions = data?.intervention_response_history ?? [];
  const medical = data?.possible_physical_or_medical_contributors ?? [];

  return (
    <section className="behavioural-intelligence-panel" aria-labelledby="behavioural-intelligence-heading">
      <header className="behavioural-intelligence-header">
        <div>
          <p className="behavioural-intelligence-eyebrow">PERSONAL CARE PATTERNS</p>
          <h3 id="behavioural-intelligence-heading">Behaviour and circumstances</h3>
          <p>What has been reported, what may be associated with it, and what may need a closer look.</p>
        </div>
        <button type="button" className="behavioural-intelligence-refresh" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="Refresh behavioural information">
          <RefreshCw size={17} aria-hidden /> {refreshing ? "Checking…" : "Refresh"}
        </button>
      </header>

      {error && <p className="behavioural-intelligence-error" role="alert">{error}</p>}

      {data && (
        <>
          <div className="behavioural-intelligence-baseline">
            <strong>{data.baseline?.status === "provisional_only" ? "Early picture only" : "Personal pattern not yet established"}</strong>
            <p>{data.baseline?.reason || "There is not enough recorded information to establish what is usual for this person."}</p>
            <small>Observation coverage: {data.baseline?.observation_coverage === "covered" ? "recorded" : "not established"}. Missing reports do not mean the behaviour did not happen.</small>
          </div>

          {candidates.length > 0 && (
            <div className="behavioural-intelligence-decisions" aria-label="Suggested care review">
              <h4>What may need attention</h4>
              {candidates.map((item) => (
                <article key={item.candidate_id} className={item.priority === "prompt_review" ? "behavioural-decision is-prompt" : "behavioural-decision"}>
                  <div className="behavioural-decision-title">
                    {item.priority === "prompt_review" ? <AlertTriangle size={17} aria-hidden /> : <Info size={17} aria-hidden />}
                    <strong>{item.title}</strong>
                  </div>
                  <p>{item.reason}</p>
                  <p>{item.required_human_action}</p>
                  <small>{item.source_record_ids?.length ?? item.evidence_ids.length} linked source record(s) · Review suggestion only</small>
                  <small>{item.prohibited_inference}</small>
                </article>
              ))}
            </div>
          )}

          {medical.length > 0 && (
            <div className="behavioural-intelligence-medical">
              <h4>Physical or medical changes to consider</h4>
              {medical.map((item, index) => (
                <article key={`${item.behaviour_category}-${index}`}>
                  <strong>{label(item.behaviour_category)}</strong>
                  <p>{item.interpretation}</p>
                  <p>{item.guidance}</p>
                  {item.temporally_associated_observations?.length ? (
                    <ul className="behavioural-intelligence-related-observations">
                      {item.temporally_associated_observations.map((related, relatedIndex) => (
                        <li key={`${related.evidence_id}-${relatedIndex}`}>
                          <span>{related.source_attribute || related.possible_contributor.replaceAll("_", " ")}</span>
                          <small>
                            {related.time_difference_hours} hour(s) from the behavioural observation · {related.relationship_status === "same_source_co_report" ? "Recorded in the same source" : "Separate observation recorded nearby in time"}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <small>{item.source_record_ids?.length ?? item.evidence_ids.length} linked source record(s)</small>
                </article>
              ))}
            </div>
          )}

          <div className="behavioural-intelligence-section">
            <h4>Repeated behaviour</h4>
            {findings.length ? findings.map((item) => (
              <article key={item.category} className="behavioural-intelligence-finding">
                <strong>{label(item.category)}</strong>
                <p>{item.interpretation}</p>
                <small>{item.observation_count} recorded observation(s) across {item.distinct_observation_days} day(s) · {dateLabel(item.first_observed_at)} to {dateLabel(item.last_observed_at)}</small>
                {item.personal_history_reference && (
                  <small>
                    Available history for this behaviour spans {item.personal_history_reference.observed_span_days} day(s). This is a descriptive reference, not a stable personal baseline; observation coverage is unknown.
                  </small>
                )}
                <small>{item.distinct_reporter_count ?? 0} distinct reporter(s) recorded · {item.distinct_source_count ?? item.source_record_ids?.length ?? item.evidence_ids.length} source record(s). This is not independent clinical confirmation.</small>
                <small>{item.source_references.map((source) => source.observer_label).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ") || "Reporter not identified in the available record"}</small>
                <p className="behavioural-intelligence-caveat">{item.recorded_frequency_context?.interpretation || "Recorded counts are not a true rate without observation coverage."}</p>
              </article>
            )) : <p>No recurring behavioural pattern is supported by the available accepted observations. This does not establish that no behaviour changes have occurred.</p>}
          </div>

          <div className="behavioural-intelligence-section">
            <h4>Situations reported alongside behaviour</h4>
            {associations.length ? associations.map((item, index) => (
              <article key={`${item.behaviour_category}-${item.context_dimension}-${index}`}>
                <strong>{label(item.behaviour_category)} · {contextLabel(item.context_dimension)}</strong>
                <p>{item.context_value}</p>
                <small>{item.observation_count} linked observation(s) from {item.distinct_reporter_count ?? 0} distinct reporter(s) · Suspected association, not an established trigger</small>
                <p>{item.alternative_explanations.join(" ")}</p>
              </article>
            )) : <p>There is not enough repeated context to identify a suspected association yet.</p>}
          </div>

          <div className="behavioural-intelligence-section">
            <h4>What has helped before</h4>
            {interventions.length ? interventions.map((item, index) => (
              <article key={`${item.intervention}-${item.recorded_response}-${index}`}>
                <strong>{item.intervention}</strong>
                <p>{item.recorded_response.replaceAll("_", " ")}</p>
                <small>{item.observation_count} recorded occasion(s) · {item.distinct_reporter_count ?? 0} distinct reporter(s) · {label(item.behaviour_category)}</small>
                <p>{item.interpretation}</p>
              </article>
            )) : <p>No intervention response history is available yet.</p>}
          </div>

          <footer className="behavioural-intelligence-limitations">
            <strong>Important</strong>
            <p>Behaviour can change for many reasons, including physical illness, pain, medication changes, sleep disruption or changes in surroundings. SolenOS cannot determine the cause or diagnose a condition. New, sudden, marked or worsening changes should be discussed promptly with a healthcare professional.</p>
            <small>{data.coverage_and_uncertainty?.eligible_behaviour_observation_count ?? 0} accepted behavioural observation(s) reviewed. {data.coverage_and_uncertainty?.source_scan_truncated ? "The source review was limited; some records may not be included." : ""}</small>
            {(data.coverage_and_uncertainty?.excluded_observations?.missing_event_time ?? 0) > 0 && (
              <small>
                {data.coverage_and_uncertainty?.excluded_observations?.missing_event_time} report(s) could not be placed on the timeline because the event date or time was not clear. They are not counted as recurring patterns.
              </small>
            )}
            {(data.coverage_and_uncertainty?.excluded_observations?.uncertain_or_inferred ?? 0) > 0 && (
              <small>
                {data.coverage_and_uncertainty?.excluded_observations?.uncertain_or_inferred} report(s) used uncertain or inferred wording and were not counted as established behavioural observations.
              </small>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
