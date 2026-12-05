"use client";

import { useEffect, useRef, useState } from "react";
import {
  listCideDecisions,
  recordCideDecisionOutcome,
  type CideDecision,
  type CideDecisionOutcomeInput,
} from "@/api/change-intelligence";
import {
  caregiverSafeGeneratedText,
  caregiverSafeChangeText,
  caregiverStatusLabel,
} from "@/lib/caregiver-language";

function outcomeLabel(outcome: { event_type: string; outcome_status: string }): string {
  if (outcome.event_type === "caregiver_response" && outcome.outcome_status === "acknowledged") return "Caregiver saw this update";
  if (outcome.event_type === "professional_contacted" && outcome.outcome_status === "completed") return "Professional contact reported";
  if (outcome.event_type === "outcome_observed") {
    if (outcome.outcome_status === "improved") return "Improvement reported";
    if (outcome.outcome_status === "worsened") return "Worsening reported";
    if (outcome.outcome_status === "unchanged") return "No change reported";
    if (outcome.outcome_status === "unknown") return "Outcome not yet known";
  }
  if (outcome.outcome_status === "planned") return "Next step planned";
  if (outcome.outcome_status === "not_followed") return "Planned step not completed";
  if (outcome.outcome_status === "unable_to_act") return "Caregiver unable to act";
  if (outcome.outcome_status === "corrected") return "Correction reported";
  return caregiverStatusLabel(outcome.outcome_status) ?? "Update recorded";
}

function classificationLabel(value: CideDecision["classification"]): string {
  const labels: Record<CideDecision["classification"], string> = {
    immediate_safety_concern: "Possible emergency warning sign",
    prompt_professional_attention: "Worth discussing with a healthcare professional",
    emerging_pattern: "A pattern may be emerging",
    clarification_required: "Needs a little more information",
    continue_monitoring: "Continue watching for changes",
    positive_change: "A possible improvement",
    conflicting_evidence: "Reports do not match",
    no_meaningful_change_detected: "No meaningful change found in covered areas",
  };
  return labels[value] ?? "Care update";
}

function formatRecordedAt(value: string | null | undefined): string {
  if (!value) return "Time not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Time not recorded" : parsed.toLocaleString();
}

function idempotencyKey(eventType: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  // The key is scoped by person + decision in the API, so it need not repeat
  // the full decision UUID. Keep it comfortably below the 96-character limit.
  return `${eventType.slice(0, 24)}:${Date.now()}:${random.slice(0, 32)}`;
}

export function CareDecisionPanel({ personId }: { personId: string }) {
  const personIdRef = useRef(personId);
  const idempotencyKeysRef = useRef<Record<string, string>>({});
  personIdRef.current = personId;
  const [decisions, setDecisions] = useState<CideDecision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    setDecisions([]);
    setExpandedIds([]);
    setSavingIds([]);
    idempotencyKeysRef.current = {};
    async function load() {
      if (!personId) return;
      setLoading(true);
      setError(false);
      try {
        const rows = await listCideDecisions(personId, 200);
        if (!active || personIdRef.current !== personId) return;
        setDecisions(rows);
      } catch {
        if (active && personIdRef.current === personId) setError(true);
      } finally {
        if (active && personIdRef.current === personId) setLoading(false);
      }
    }
    const refresh = () => { void load(); };
    void load();
    window.addEventListener("careRecordUpdated", refresh);
    window.addEventListener("careDecisionRefresh", refresh);
    return () => {
      active = false;
      window.removeEventListener("careRecordUpdated", refresh);
      window.removeEventListener("careDecisionRefresh", refresh);
    };
  }, [personId]);

  async function recordOutcome(decision: CideDecision, eventType: CideDecisionOutcomeInput["event_type"],
    outcomeStatus: CideDecisionOutcomeInput["outcome_status"], description: string) {
    if (savingIds.includes(decision.id)) return;
    setSavingIds((current) => [...current, decision.id]);
    setError(false);
    const actionKey = `${decision.id}:${eventType}:${outcomeStatus}`;
    const requestKey = idempotencyKeysRef.current[actionKey]
      ?? (idempotencyKeysRef.current[actionKey] = idempotencyKey(eventType));
    try {
      const outcome = await recordCideDecisionOutcome(decision.id, {
        idempotency_key: requestKey,
        event_type: eventType,
        outcome_status: outcomeStatus,
        description,
      }, personId);
      if (personIdRef.current !== personId) return;
      delete idempotencyKeysRef.current[actionKey];
      setDecisions((current) => current.map((item) => item.id === decision.id
        ? { ...item, outcomes: [...(item.outcomes ?? []), outcome] }
        : item));
      // The backend may have created a superseding decision using this outcome.
      window.dispatchEvent(new Event("careDecisionRefresh"));
    } catch {
      if (personIdRef.current === personId) setError(true);
    } finally {
      if (personIdRef.current === personId) {
        setSavingIds((current) => current.filter((id) => id !== decision.id));
      }
    }
  }

  function toggleDetails(decisionId: string) {
    setExpandedIds((current) => current.includes(decisionId)
      ? current.filter((id) => id !== decisionId)
      : [...current, decisionId]);
  }

  if (!personId) return null;

  return (
    <section className="cide-decision-section" aria-labelledby="cide-decision-heading">
      <div className="lcr-current-facts">
        <h3 id="cide-decision-heading">Care changes and next steps</h3>
        <p className="panel-muted">
          SolenOS compares saved care information, checks what is uncertain and records why it suggests a next step.
        </p>
        {loading ? <p role="status" className="panel-muted">Checking saved care decisions…</p> : null}
        {error ? (
          <p role="alert" className="panel-muted">
            Care decisions could not be loaded or saved. No conclusion should be drawn from this.
          </p>
        ) : null}
        {!loading && !error && decisions.length === 0 ? (
          <p className="panel-muted">
            No care decision has been recorded yet. This does not mean that nothing has changed; there may not be enough saved information to assess it.
          </p>
        ) : null}
        {!loading && decisions.length > 0 ? (
          <ul>
            {decisions.map((decision) => {
              const emergency = decision.classification === "immediate_safety_concern";
              const safeTitle = caregiverSafeGeneratedText(decision.title) ?? "Care information needs review";
              const safeAction = caregiverSafeGeneratedText(decision.recommended_action) ?? (
                emergency
                  ? "If these symptoms are happening now or may still be present, contact local emergency medical services immediately."
                  : "Review the saved care information and seek appropriate help if needed."
              );
              const outcomes = decision.outcomes ?? [];
              const acknowledged = outcomes.some((item) =>
                item.event_type === "caregiver_response" && item.outcome_status === "acknowledged"
              );
              const professionalContactReported = outcomes.some((item) =>
                item.event_type === "professional_contacted" && item.outcome_status === "completed"
              );
              const shouldOfferProfessionalContact = ["prompt_professional_attention", "emerging_pattern"].includes(decision.classification);
              const professionalContactLabel = professionalContactReported
                ? "Record another professional contact"
                : "Record that I contacted their healthcare professional";
              const safeQuestion = decision.missing_information
                .map((item) => caregiverSafeGeneratedText(item.question ?? item.description))
                .filter((value): value is string => Boolean(value));
              const safeConflicts = decision.conflicting_information
                .map((item) => caregiverSafeChangeText(item.description))
                .filter((value): value is string => Boolean(value));
              const safeKnown = decision.known_information
                .map((item) => caregiverSafeChangeText(item.explanation ?? item.title))
                .filter((value): value is string => Boolean(value));
              const baselineComparisons = decision.baseline_comparison.map((item) => {
                const before = caregiverStatusLabel(String(item.previous_state ?? "")) ?? caregiverSafeChangeText(item.previous_state);
                const after = caregiverStatusLabel(String(item.current_state ?? "")) ?? caregiverSafeChangeText(item.current_state);
                return before && after ? `Earlier: ${before}. More recently: ${after}.` : null;
              }).filter((value): value is string => Boolean(value));
              const contextualFactors = decision.contextual_factors
                .map((value) => caregiverSafeChangeText(value))
                .filter((value): value is string => Boolean(value));
              const persistenceNotes = decision.temporal_assessment
                .map((item) => typeof item.persistence_days === "number" && item.persistence_days > 0
                  ? `Observed across ${item.persistence_days} days`
                  : null)
                .filter((value): value is string => Boolean(value));
              const expanded = expandedIds.includes(decision.id);
              return (
                <li
                  key={decision.id}
                  className="lcr-current-fact"
                  role={emergency ? "alert" : undefined}
                  data-cide-classification={decision.classification}
                >
                  <small>{classificationLabel(decision.classification)}</small>
                  <strong>{safeTitle}</strong>
                  <p>{safeAction}</p>
                  {decision.evidence_ids.length > 0 ? (
                    <small>
                      Based on {decision.evidence_ids.length} linked {decision.evidence_ids.length === 1 ? "care record" : "care records"} · Saved {formatRecordedAt(decision.created_at)}
                    </small>
                  ) : (
                    <small>Saved {formatRecordedAt(decision.created_at)}</small>
                  )}
                  {(safeQuestion.length > 0 || safeConflicts.length > 0 || safeKnown.length > 0 || baselineComparisons.length > 0 || contextualFactors.length > 0 || persistenceNotes.length > 0) ? (
                    <div className="cide-decision-details">
                      <button type="button" className="lcr-text-action" onClick={() => toggleDetails(decision.id)}>
                        {expanded ? "Hide supporting details" : "See what SolenOS considered"}
                      </button>
                      {expanded ? (
                        <div>
                          {baselineComparisons.length > 0 ? (
                            <>
                              <strong>Compared with earlier care</strong>
                              <ul>{baselineComparisons.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                          {persistenceNotes.length > 0 ? (
                            <>
                              <strong>How long this has been observed</strong>
                              <ul>{persistenceNotes.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                          {safeKnown.length > 0 ? (
                            <>
                              <strong>Information considered</strong>
                              <ul>{safeKnown.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                          {contextualFactors.length > 0 ? (
                            <>
                              <strong>Other relevant context</strong>
                              <ul>{contextualFactors.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                          {safeQuestion.length > 0 ? (
                            <>
                              <strong>What is still unclear</strong>
                              <ul>{safeQuestion.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                          {safeConflicts.length > 0 ? (
                            <>
                              <strong>Reports that differ</strong>
                              <ul>{safeConflicts.map((value, index) => <li key={index}>{value}</li>)}</ul>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {outcomes.length > 0 ? (
                    <div className="cide-decision-outcomes">
                      <small>Updates you have recorded</small>
                      <ul>
                        {outcomes.map((outcome) => (
                          <li key={outcome.id}>
                            {caregiverStatusLabel(outcome.outcome_status) ?? "Update recorded"} · {formatRecordedAt(outcome.created_at)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <details className="cide-decision-outcome-capture">
                    <summary>What happened after this?</summary>
                    <div className="cide-decision-actions">
                      <button type="button" className="lcr-text-action" disabled={savingIds.includes(decision.id)}
                        onClick={() => void recordOutcome(decision, "outcome_observed", "improved", "The caregiver reports that the situation improved after the previous decision.")}>
                        It improved
                      </button>
                      <button type="button" className="lcr-text-action" disabled={savingIds.includes(decision.id)}
                        onClick={() => void recordOutcome(decision, "outcome_observed", "worsened", "The caregiver reports that the situation worsened after the previous decision.")}>
                        It got worse
                      </button>
                      <button type="button" className="lcr-text-action" disabled={savingIds.includes(decision.id)}
                        onClick={() => void recordOutcome(decision, "outcome_observed", "unchanged", "The caregiver reports that the situation has not changed since the previous decision.")}>
                        No change yet
                      </button>
                      <button type="button" className="lcr-text-action" disabled={savingIds.includes(decision.id)}
                        onClick={() => void recordOutcome(decision, "outcome_observed", "unknown", "The caregiver reports that the outcome is not known yet.")}>
                        Not sure yet
                      </button>
                    </div>
                  </details>
                  <div className="cide-decision-actions">
                    <button
                      type="button"
                      className="lcr-text-action"
                      disabled={acknowledged || savingIds.includes(decision.id)}
                      onClick={() => void recordOutcome(
                        decision, "caregiver_response", "acknowledged",
                        "The caregiver reported seeing this care decision.",
                      )}
                    >
                      {savingIds.includes(decision.id) ? "Saving…" : acknowledged ? "Seen" : "I've seen this"}
                    </button>
                    {shouldOfferProfessionalContact ? (
                      <button
                        type="button"
                        className="lcr-text-action"
                        disabled={savingIds.includes(decision.id)}
                        onClick={() => void recordOutcome(
                          decision, "professional_contacted", "completed",
                          "The caregiver reported contacting the person's healthcare professional.",
                        )}
                      >
                        {professionalContactLabel}
                      </button>
                    ) : null}
                  </div>
                  <small>These updates record what you tell SolenOS. They do not verify a clinical outcome or prove what caused a change.</small>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
