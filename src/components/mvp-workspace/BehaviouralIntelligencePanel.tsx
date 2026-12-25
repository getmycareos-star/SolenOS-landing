"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Info, RefreshCw } from "lucide-react";
import { getPersonId } from "@/api/client";
import { getBehaviouralIntelligence, type BehaviouralIntelligence } from "@/api/change-intelligence";
import { caregiverSafeAssistantText } from "@/lib/caregiver-language";

const CATEGORY_LABELS: Record<string, string> = {
  agitation: "Agitation",
  anxiety_fear: "Anxiety or fear",
  distress: "Distress",
  confusion_disorientation: "Confusion or seeming lost",
  wandering: "Wandering",
  restlessness: "Restlessness",
  sleep_behaviour: "Changes in sleep",
  repetitive_questions: "Repeated questions",
  social_withdrawal_or_change: "Spending less time with others",
  personal_care_resistance: "Difficulty with washing or dressing",
  unusual_behaviour: "Behaviour that is unusual for them",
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
  caregiver_approach: "How care was offered",
  communication: "Communication",
  routine_change: "Routine change",
  time_of_day: "Time of day",
  possible_discomfort: "Possible pain or discomfort",
  intervention: "What was tried",
  response: "What happened afterwards",
  outcome: "What happened",
  duration: "Duration",
  intensity: "Intensity",
  caregiver_impact: "How this affects the family",
  supervision_requirement: "Need for someone nearby",
  care_task_difficulty: "Difficulty with care tasks",
};

function contextLabel(value: string): string {
  return CONTEXT_LABELS[value] ?? value.replaceAll("_", " ");
}

const PLAIN_LANGUAGE: Array<[string, string]> = [
  ["Source wording describes a sudden or marked behavioural change.", "The report describes a sudden or major change."],
  ["Other unrecorded circumstances may contribute.", "Other things that were not written down may also matter."],
  ["The association may be coincidental or reflect recording patterns.", "These things may have happened at the same time by chance, or some reports may be missing."],
  ["A physical or medical contributor may be present.", "A health or physical problem may also be involved."],
  ["Caregiver-reviewed Companion conversation", "Caregiver report"],
  ["Physical or medical observations were recorded near a behavioural episode.", "A health or physical change was also reported around this time."],
  ["Consider prompt medical assessment", "Contact a healthcare professional promptly"],
  ["Consider physical or medical factors", "Check whether a health or physical problem may be involved"],
  ["Review the recurring circumstances", "Look at what was happening around these changes"],
  ["Review caregiver support needs", "Check whether the family needs more support"],
  ["Continue recording meaningful changes", "Keep noting important changes"],
  ["Recorded observations do not establish a stable personal baseline without explicit subject-specific observation coverage. Any provisional baseline must remain qualified.", "We do not yet know the person’s usual pattern. The notes so far may not cover enough of their day-to-day life."],
  ["Repeated source-linked reports are present.", "The saved reports describe this behaviour more than once."],
  ["There are not yet enough distinct observations to describe a recurring pattern.", "There are not enough separate reports yet to say whether this behaviour is happening repeatedly."],
  ["This describes the available recorded history for this behaviour. It is not a complete or stable personal baseline because observation coverage is unknown.", "This is what has been recorded so far. It may not show the person’s usual pattern because we do not know how much of the time has been covered."],
  ["These are recorded counts, not rates. A change in reporting frequency or missing observation coverage may explain the difference.", "These are counts of saved reports, not a measure of how often this happens. Fewer reports may simply mean fewer occasions were recorded."],
  ["A suspected association is not an established trigger or cause.", "Things happening around the same time may be connected, but that does not prove they caused the behaviour."],
  ["Observation coverage is not established; recorded counts cannot be interpreted as true frequency or absence.", "We do not know how much of the time was recorded. These counts cannot tell us the person’s usual pattern, and missing reports do not mean nothing happened."],
  ["The source scan was truncated; this assessment may omit relevant observations.", "The review could not include every saved report. Some relevant details may be missing."],
  ["Recorded response history only; sequence does not establish that the intervention caused the outcome.", "This shows what was tried and what was reported afterwards. It does not prove that the action caused the change."],
  ["Physical or medical observations near a behavioural event are possible contributors to review only; temporal proximity does not establish a cause.", "A health or physical change was recorded around the same time. It may be worth checking, but this does not show that it caused the behaviour."],
  ["If this behaviour change is new, sudden, marked or worsening, seek prompt professional assessment because physical or medical causes may contribute. Seek urgent help if the person is acutely unwell or in immediate danger. SolenOS cannot determine the cause.", "If this change is new, sudden, major or getting worse, contact a healthcare professional promptly. Get urgent help if the person is very unwell or in immediate danger. SolenOS cannot tell you what caused the change."],
  ["This finding does not identify a condition or establish that a physical observation caused the behaviour.", "This does not identify an illness or prove that the health change caused the behaviour."],
  ["Repeated behavioural observations or suspected context associations are recorded. Review the original reports and consider whether relevant circumstances are missing.", "The reports describe this behaviour more than once, sometimes alongside similar circumstances. It may help to review what was happening at the time."],
  ["Review the source observations and add context only if it is known. Do not assume an associated circumstance is the cause.", "Look back at the reports. Add details only when someone knows them. Do not assume that something happening at the same time caused the behaviour."],
  ["This is a deterministic review aid, not a diagnosis, clinical assessment, or emergency triage service.", "This is a summary of saved reports. It is not a diagnosis or a replacement for medical advice."],
  ["No detected pattern does not mean no behavioural concern exists.", "Not finding a pattern does not mean there is nothing to be concerned about."],
];

function plainLanguage(value?: string | null): string {
  if (!value) return "";
  let result = value;
  for (const [technical, plain] of PLAIN_LANGUAGE) result = result.replaceAll(technical, plain);
  return result.replaceAll("temporal_association_only", "recorded around the same time")
    .replaceAll("same_source_co_report", "mentioned in the same report")
    .replaceAll("reported_improvement", "the person seemed better afterwards")
    .replaceAll("no_change_reported", "no change was reported")
    .replaceAll("worsening_reported", "the person seemed worse afterwards")
    .replaceAll("unknown_response", "what happened afterwards was not clear")
    .replaceAll("_", " ");
}

function reportCount(count: number, noun = "report"): string {
  return count + " " + noun + (count === 1 ? "" : "s");
}

function reporterCount(count: number): string {
  return count > 0
    ? count + (count === 1 ? " person reported this" : " people reported this")
    : "The reports do not say who noticed this";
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
        setError("We could not load these care notes. Your saved information has not been changed.");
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
  if (loading && !data) return <section className="behavioural-intelligence-panel" aria-label="Changes in behaviour"><p role="status">Looking through saved care notes…</p></section>;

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
          <p className="behavioural-intelligence-eyebrow">CARE NOTES</p>
          <h3 id="behavioural-intelligence-heading">Changes in behaviour</h3>
          <p>A simple summary of what has changed, what was happening at the time, and what may need checking.</p>
        </div>
        <button type="button" className="behavioural-intelligence-refresh" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="Refresh care notes">
          <RefreshCw size={17} aria-hidden /> {refreshing ? "Checking…" : "Refresh"}
        </button>
      </header>

      {error && <p className="behavioural-intelligence-error" role="alert">{error}</p>}

      {data && (
        <>
          <div className="behavioural-intelligence-baseline">
            <strong>{data.baseline?.status === "provisional_only" ? "An early picture is beginning to form" : "We do not know their usual pattern yet"}</strong>
            <p>{plainLanguage(data.baseline?.reason) || "There are not enough saved notes yet to understand what is usual for this person."}</p>
            <small>We do not know how much of the day these notes cover. No report does not mean the behaviour did not happen.</small>
          </div>

          {candidates.length > 0 && (
            <div className="behavioural-intelligence-decisions" aria-label="Suggested care review">
              <h4>What may need checking</h4>
              {candidates.map((item) => (
                <article key={item.candidate_id} className={item.priority === "prompt_review" ? "behavioural-decision is-prompt" : "behavioural-decision"}>
                  <div className="behavioural-decision-title">
                    {item.priority === "prompt_review" ? <AlertTriangle size={17} aria-hidden /> : <Info size={17} aria-hidden />}
                    <strong>{plainLanguage(item.title)}</strong>
                  </div>
                  <p>{plainLanguage(item.reason)}</p>
                  <p>{plainLanguage(item.required_human_action)}</p>
                  <small>{reportCount(item.source_record_ids?.length ?? item.evidence_ids.length, "saved report")} used · For you to review; no changes are made automatically.</small>
                  <small>{plainLanguage(item.prohibited_inference)}</small>
                </article>
              ))}
            </div>
          )}

          {medical.length > 0 && (
            <div className="behavioural-intelligence-medical">
              <h4>Health or physical changes to check</h4>
              {medical.map((item, index) => (
                <article key={`${item.behaviour_category}-${index}`}>
                  <strong>{label(item.behaviour_category)}</strong>
                  <p>{plainLanguage(item.interpretation)}</p>
                  <p>{plainLanguage(item.guidance)}</p>
                  {item.temporally_associated_observations?.length ? (
                    <ul className="behavioural-intelligence-related-observations">
                      {item.temporally_associated_observations.map((related, relatedIndex) => (
                        <li key={`${related.evidence_id}-${relatedIndex}`}>
                          <span>{plainLanguage(related.source_attribute || related.possible_contributor)}</span>
                          <small>
                            {related.time_difference_hours} hour(s) apart · {plainLanguage(related.relationship_status)}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <small>{reportCount(item.source_record_ids?.length ?? item.evidence_ids.length, "saved report")}</small>
                </article>
              ))}
            </div>
          )}

          <div className="behavioural-intelligence-section">
            <h4>Changes seen more than once</h4>
            {findings.length ? findings.map((item) => (
              <article key={item.category} className="behavioural-intelligence-finding">
                <strong>{label(item.category)}</strong>
                <p>{plainLanguage(item.interpretation)}</p>
                <small>{reportCount(item.observation_count, "report")} across {item.distinct_observation_days} day(s) · {dateLabel(item.first_observed_at)} to {dateLabel(item.last_observed_at)}</small>
                {item.personal_history_reference && (
                  <small>
                    Reports about this behaviour span {item.personal_history_reference.observed_span_days} day(s). This is only the history we have; it may not show the person’s usual pattern.
                  </small>
                )}
                <small>{reporterCount(item.distinct_reporter_count ?? 0)} · {reportCount(item.distinct_source_count ?? item.source_record_ids?.length ?? item.evidence_ids.length, "saved report")}. These reports are not a medical confirmation.</small>
                <small>{item.source_references.map((source) => caregiverSafeAssistantText(source.observer_label) || (source.observer_caregiver_id ? "Caregiver identity recorded" : "")).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ") || "The report does not say who noticed this"}</small>
                <p className="behavioural-intelligence-caveat">{plainLanguage(item.recorded_frequency_context?.interpretation) || "These are saved report counts, not a measure of how often this happens."}</p>
              </article>
            )) : <p>The saved reports do not yet show a repeated pattern. This does not mean that no changes have happened.</p>}
          </div>

          <div className="behavioural-intelligence-section">
            <h4>What was happening at the time</h4>
            {associations.length ? associations.map((item, index) => (
              <article key={`${item.behaviour_category}-${item.context_dimension}-${index}`}>
                <strong>{label(item.behaviour_category)} · {contextLabel(item.context_dimension)}</strong>
                <p>{plainLanguage(item.context_value)}</p>
                <small>Reported {item.observation_count} time(s). {reporterCount(item.distinct_reporter_count ?? 0)}. These things were reported together; we do not know whether one caused the other.</small>
                <p>{item.alternative_explanations.map(plainLanguage).join(" ")}</p>
              </article>
            )) : <p>There are not enough reports yet to see whether the same circumstances keep appearing.</p>}
          </div>

          <div className="behavioural-intelligence-section">
            <h4>What people tried and what happened</h4>
            {interventions.length ? interventions.map((item, index) => (
              <article key={`${item.intervention}-${item.recorded_response}-${index}`}>
                <strong>{plainLanguage(item.intervention)}</strong>
                <p>{plainLanguage(item.recorded_response)}</p>
                <small>{reportCount(item.observation_count, "occasion")} · {reporterCount(item.distinct_reporter_count ?? 0)} · {label(item.behaviour_category)}</small>
                <p>{plainLanguage(item.interpretation)}</p>
              </article>
            )) : <p>No notes yet say what was tried or what happened afterwards.</p>}
          </div>

          <footer className="behavioural-intelligence-limitations">
            <strong>Important</strong>
            <p>A change in behaviour can have many causes, including pain, illness, medicine changes, poor sleep or changes around the person. SolenOS cannot tell you the cause. Speak to a healthcare professional promptly about a change that is new, sudden, major or getting worse.</p>
            <small>We reviewed {reportCount(data.coverage_and_uncertainty?.eligible_behaviour_observation_count ?? 0, "saved report about behaviour")}. {data.coverage_and_uncertainty?.source_scan_truncated ? "We could not review every saved report, so some details may be missing." : ""}</small>
            {(data.coverage_and_uncertainty?.excluded_observations?.missing_event_time ?? 0) > 0 && (
              <small>
                {reportCount(data.coverage_and_uncertainty?.excluded_observations?.missing_event_time ?? 0)} did not include a clear date or time. We could not use them to check for repeated patterns.
              </small>
            )}
            {(data.coverage_and_uncertainty?.excluded_observations?.uncertain_or_inferred ?? 0) > 0 && (
              <small>
                {reportCount(data.coverage_and_uncertainty?.excluded_observations?.uncertain_or_inferred ?? 0)} described behaviour in uncertain terms. We have not treated them as confirmed reports of what happened.
              </small>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
