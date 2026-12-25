"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { caregiverInformationLabel, caregiverSourceText, caregiverSafeAssistantText, caregiverSafeChangeText, caregiverSafeErrorMessage, caregiverSafeGeneratedText, caregiverStatusLabel, caregiverSituationStateLabel } from "@/lib/caregiver-language";
import {
  getPersistedChangeDetail,
  getPersistedPatternDetail,
  listPersistedChanges,
  listPersistedPatterns,
  listPersistedSituations,
  getPersistedSituationDetail,
  reassessPersistedChangeIntelligence,
  type ChangeDetail,
  type PersistedChange,
  type PersistedPattern,
  type PersistedSituation,
  type SituationDetail,
  type PatternDetail,
  type SituationTrajectoryState,
  transitionChangeConfirmation,
  transitionSituationState,
  getSignificanceAssessmentReviews,
  createSignificanceAssessmentReview,
  type SignificanceAssessmentReviewHistory,
  listCideDecisions,
  evaluateCideDecisions,
  recordCideDecisionOutcome,
  type CideDecision,
  type CideOutcomeInput,
} from "@/api/change-intelligence";

function caregiverReviewActionLabel(action: string): string {
  switch (action) {
    case "acknowledge": return "You reviewed this";
    case "dispute": return "You disagreed";
    case "correct": return "You suggested a correction";
    case "follow_up": return "You asked for follow-up";
    default: return "Review saved";
  }
}

function caregiverChangeLabel(change: PersistedChange): string {
  // A first appearance in an incomplete history is not proof of a new onset.
  if (change.change_type === "emergence" && change.baseline_coverage_status !== "covered") {
    return "First mentioned in the notes we have";
  }
  if (
    ["cessation", "disappearance"].includes(change.change_type) &&
    change.baseline_coverage_status === "covered" &&
    change.current_coverage_status === "covered"
  ) {
    return caregiverStatusLabel(change.change_type) ?? "No longer reported";
  }
  if (change.significance_verdict === "insufficient_evidence" &&
    !["cessation", "disappearance"].includes(change.change_type)) {
    return "Needs more information";
  }
  // Frequency changes require comparable observation coverage. Without it,
  // show the uncertainty instead of presenting a directional change as settled.
  if (
    ["increase", "decrease", "cessation", "disappearance", "recurrence", "stabilization"].includes(change.change_type) &&
    (change.baseline_coverage_status !== "covered" || change.current_coverage_status !== "covered")
  ) {
    return "Needs more information";
  }
  return caregiverStatusLabel(change.change_type) ?? "Care change";
}

function formatWindow(start: string | null, end: string | null): string {
  if (!start || !end) return "Time period not recorded";
  const left = new Date(start);
  const right = new Date(end);
  if (Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return "Dates are not available";
  return `${left.toLocaleDateString()} – ${right.toLocaleDateString()}`;
}

function formatChangeEvidenceTime(source: {
  occurred_at?: string | null;
  recorded_at?: string | null;
  time_provenance?: string | null;
}): string {
  const missingEventTime = source.time_provenance === "server_recorded_at" || source.time_provenance === "entry_time_defaulted";
  const value = missingEventTime ? source.recorded_at ?? source.occurred_at : source.occurred_at ?? source.recorded_at;
  if (!value) return missingEventTime ? "Event time not provided" : "Time not recorded";
  const date = new Date(value);
  const formatted = Number.isNaN(date.getTime()) ? "Time not recorded" : date.toLocaleString();
  return missingEventTime ? `Event time not provided · Added ${formatted}` : `Happened ${formatted}`;
}

function cideClassificationLabel(classification: string): string {
  switch (classification) {
    case "immediate_safety_concern": return "Immediate safety concern";
    case "prompt_professional_attention": return "Contact a healthcare professional";
    case "emerging_pattern": return "A change may be emerging";
    case "clarification_required": return "More information needed";
    case "continue_monitoring": return "Continue monitoring";
    case "positive_change": return "Positive change noticed";
    case "conflicting_evidence": return "Reports do not agree";
    default: return "Care finding";
  }
}

function cideUrgencyLabel(urgency: string): string {
  switch (urgency) {
    case "immediate": return "Act now";
    case "prompt": return "Prompt follow-up";
    case "routine": return "Routine follow-up";
    default: return "Timing not established";
  }
}

function cideSafetyStatusSummary(decision: CideDecision): string | null {
  if (decision.classification !== "immediate_safety_concern") return null;
  const latest = decision.outcomes
    ?.filter((item) => item.cide_event_type === "safety_status_checked")
    .slice(-1)[0];
  if (!latest) return "The person's current status has not been confirmed in SolenOS.";
  switch (latest.outcome_status) {
    case "happening_now": return "You reported that this is happening now.";
    case "not_happening_now": return "You reported that this is no longer happening. Seek urgent medical advice about what happened.";
    case "emergency_services_contacted": return "You reported that emergency services have been contacted. Follow their instructions.";
    case "unknown": return "You reported that the person's current status is not known.";
    default: return "The person's current status has not been confirmed in SolenOS.";
  }
}

function cideOutcomeLabel(outcome: string): string {
  switch (outcome) {
    case "acknowledged": return "Reviewed";
    case "planned": return "Action planned";
    case "completed": return "Action recorded";
    case "not_followed": return "Action not taken";
    case "unable_to_act": return "Not able to act yet";
    case "improved": return "Improvement reported";
    case "worsened": return "Worsening reported";
    case "unchanged": return "No change reported";
    case "corrected": return "Decision correction recorded";
    case "happening_now": return "You reported this is happening now";
    case "not_happening_now": return "You reported this is no longer happening";
    case "emergency_services_contacted": return "You reported that emergency services were contacted";
    default: return "Update recorded";
  }
}

/** Shows persisted backend assessments only; it never infers a care pattern from UI text. */
export function ChangeIntelligencePanel({ personId }: { personId: string }) {
  const personIdRef = useRef(personId);
  personIdRef.current = personId;
  const [changes, setChanges] = useState<PersistedChange[]>([]);
  const [cideDecisions, setCideDecisions] = useState<CideDecision[]>([]);
  const [cideLoading, setCideLoading] = useState(false);
  const [cideError, setCideError] = useState<string | null>(null);
  const [cidePartialWarning, setCidePartialWarning] = useState(false);
  const [cideEmergencyWarning, setCideEmergencyWarning] = useState(false);
  const [cideSavingIds, setCideSavingIds] = useState<string[]>([]);
  const [cideLifecycleReasons, setCideLifecycleReasons] = useState<Record<string, string>>({});
  const cideIdempotencyKeysRef = useRef<Map<string, string>>(new Map());
  const [patterns, setPatterns] = useState<PersistedPattern[]>([]);
  const [situations, setSituations] = useState<PersistedSituation[]>([]);
  const [situationStates, setSituationStates] = useState<Record<string, SituationTrajectoryState>>({});
  const [situationReasons, setSituationReasons] = useState<Record<string, string>>({});
  const [situationTransitioningIds, setSituationTransitioningIds] = useState<string[]>([]);
  const [situationDetails, setSituationDetails] = useState<Record<string, SituationDetail>>({});
  const [situationDetailLoadingIds, setSituationDetailLoadingIds] = useState<string[]>([]);
  const [expandedSituationIds, setExpandedSituationIds] = useState<string[]>([]);
  const [expandedPatternId, setExpandedPatternId] = useState<string | null>(null);
  const [patternDetails, setPatternDetails] = useState<Record<string, PatternDetail>>({});
  const [patternDetailErrors, setPatternDetailErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [expandedChangeId, setExpandedChangeId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ChangeDetail>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [confirmationReasons, setConfirmationReasons] = useState<Record<string, string>>({});
  const [significanceReviewHistory, setSignificanceReviewHistory] = useState<Record<string, SignificanceAssessmentReviewHistory>>({});
  const [significanceReviewReasons, setSignificanceReviewReasons] = useState<Record<string, string>>({});
  const [significanceCorrections, setSignificanceCorrections] = useState<Record<string, string>>({});
  const [significanceReviewErrors, setSignificanceReviewErrors] = useState<Record<string, string>>({});
  const [significanceReviewSavingIds, setSignificanceReviewSavingIds] = useState<string[]>([]);
  const [transitioningIds, setTransitioningIds] = useState<string[]>([]);
  const [changeOffset, setChangeOffset] = useState(0);
  const [patternOffset, setPatternOffset] = useState(0);
  const [hasMoreChanges, setHasMoreChanges] = useState(false);
  const [hasMorePatterns, setHasMorePatterns] = useState(false);
  const [loadingMoreChanges, setLoadingMoreChanges] = useState(false);
  const [loadingMorePatterns, setLoadingMorePatterns] = useState(false);
  const refreshCideDecisions = useCallback(async (evaluate = false) => {
    setCideLoading(true);
    setCideError(null);
    try {
      let partial = false;
      let emergencyIncomplete = false;
      if (evaluate) {
        const result = await evaluateCideDecisions(personId);
        partial = result.status === "partial" || result.source_scan_truncated === true;
        emergencyIncomplete = result.emergency_screen_status === "incomplete";
      }
      const rows = await listCideDecisions(personId);
      if (personIdRef.current === personId) {
        setCideDecisions(rows);
        setCidePartialWarning(partial || emergencyIncomplete || rows.some((item) => item.source_snapshot?.source_scan_truncated === true));
        setCideEmergencyWarning(emergencyIncomplete);
      }
    } catch {
      if (personIdRef.current === personId) {
        setCideError(evaluate
          ? "SolenOS could not complete this care review. This is not a clear result. If you think the person may be in immediate danger, contact local emergency services or seek urgent medical help. Earlier saved decisions remain available."
          : "The latest care decisions could not be loaded. The saved care information has not been changed.");
      }
    } finally {
      if (personIdRef.current === personId) setCideLoading(false);
    }
  }, [personId]);

  const saveCideOutcome = useCallback(async (
    decision: CideDecision,
    eventType: CideOutcomeInput["event_type"],
    outcomeStatus: CideOutcomeInput["outcome_status"],
    description?: string,
    evidenceIds?: string[],
  ) => {
    if (cideSavingIds.includes(decision.id)) return;
    setCideSavingIds((current) => [...current, decision.id]);
    setCideError(null);
    try {
      const linkedEvidenceIds = [...new Set((evidenceIds ?? []).filter(Boolean))].sort();
      const retryKey = `${decision.id}:${eventType}:${outcomeStatus}:${description ?? ""}:${linkedEvidenceIds.join(",")}`;
      let idempotencyKey = cideIdempotencyKeysRef.current.get(retryKey);
      if (!idempotencyKey) {
        idempotencyKey = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `cide-${decision.id}-${eventType}-${outcomeStatus}-${Date.now()}`;
        cideIdempotencyKeysRef.current.set(retryKey, idempotencyKey);
      }
      await recordCideDecisionOutcome(decision.id, {
        idempotency_key: idempotencyKey,
        event_type: eventType,
        outcome_status: outcomeStatus,
        ...(description?.trim() ? { description: description.trim() } : {}),
        ...(linkedEvidenceIds.length ? { evidence_ids: linkedEvidenceIds } : {}),
      }, personId);
      cideIdempotencyKeysRef.current.delete(retryKey);
      if (personIdRef.current !== personId) return;
      await refreshCideDecisions(false);
    } catch {
      if (personIdRef.current === personId) {
        setCideError("That update could not be saved. The earlier decision and care information remain unchanged.");
      }
    } finally {
      if (personIdRef.current === personId) {
        setCideSavingIds((current) => current.filter((id) => id !== decision.id));
      }
    }
  }, [cideSavingIds, personId, refreshCideDecisions]);

  async function changeStatus(changeId: string, status: "awaiting_confirmation" | "confirmed" | "rejected" | "inconclusive" | "resolved") {
    const reason = confirmationReasons[changeId]?.trim() ?? "";
    if (status !== "awaiting_confirmation" && !reason) {
      setDetailErrors((current) => ({ ...current, [changeId]: "Please tell us why you are confirming or correcting this change before you continue." }));
      return;
    }
    setTransitioningIds((current) => [...current, changeId]);
    setDetailErrors((current) => { const next = { ...current }; delete next[changeId]; return next; });
    try {
      const detail = details[changeId];
      const supportingIds = [
        ...(detail?.evidence.map((item) => item.id) ?? []),
        ...(detail?.assertions.map((item) => item.id) ?? []),
        ...(detail?.observations.map((item) => item.id) ?? []),
      ];
      await transitionChangeConfirmation(changeId, status, reason, [...new Set(supportingIds)], personId);
      if (personIdRef.current !== personId) return;
      const [changeRows, patternRows, situationRows] = await Promise.all([
        listPersistedChanges(undefined, 100, 0, personId), listPersistedPatterns(undefined, 100, 0, personId), listPersistedSituations(personId),
      ]);
      if (personIdRef.current !== personId) return;
      setChanges(changeRows);
      setPatterns(patternRows);
      setSituations(situationRows);
      setSituationStates({});
      setSituationReasons({});
      setChangeOffset(0);
      setPatternOffset(0);
      setHasMoreChanges(changeRows.length === 100);
      setHasMorePatterns(patternRows.length === 100);
      const refreshedDetail = await getPersistedChangeDetail(changeId, personId);
      if (personIdRef.current !== personId) return;
      setDetails((current) => ({ ...current, [changeId]: refreshedDetail }));
      setConfirmationReasons((current) => ({ ...current, [changeId]: "" }));
      await refreshCideDecisions(true);
    } catch (reason: unknown) {
      if (personIdRef.current === personId) setDetailErrors((current) => ({ ...current, [changeId]: caregiverSafeErrorMessage() }));
    } finally {
      if (personIdRef.current === personId) setTransitioningIds((current) => current.filter((id) => id !== changeId));
    }
  }

  async function togglePatternEvidence(patternId: string) {
    if (expandedPatternId === patternId) {
      setExpandedPatternId(null);
      return;
    }
    setExpandedPatternId(patternId);
    if (patternDetails[patternId] || patternDetailErrors[patternId]) return;
    try {
      const detail = await getPersistedPatternDetail(patternId, personId);
      if (personIdRef.current !== personId) return;
      setPatternDetails((current) => ({ ...current, [patternId]: detail }));
    } catch (reason: unknown) {
      if (personIdRef.current !== personId) return;
      setPatternDetailErrors((current) => ({
        ...current,
        [patternId]: caregiverSafeErrorMessage(),
      }));
    }
  }

  async function toggleEvidence(changeId: string) {
    if (expandedChangeId === changeId) {
      setExpandedChangeId(null);
      return;
    }
    setExpandedChangeId(changeId);
    if (details[changeId] || detailErrors[changeId]) return;
    try {
      const detail = await getPersistedChangeDetail(changeId, personId);
      if (personIdRef.current !== personId) return;
      setDetails((current) => ({ ...current, [changeId]: detail }));
      if (detail.significance_assessment?.id) {
        const reviewHistory = await getSignificanceAssessmentReviews(detail.significance_assessment.id, personId);
        if (personIdRef.current !== personId) return;
        setSignificanceReviewHistory((current) => ({ ...current, [changeId]: reviewHistory }));
      }
    } catch (reason: unknown) {
      if (personIdRef.current !== personId) return;
      setDetailErrors((current) => ({
        ...current,
        [changeId]: caregiverSafeErrorMessage(),
      }));
    }
  }

  async function saveSignificanceReview(
    changeId: string,
    action: "acknowledge" | "dispute" | "correct" | "follow_up",
  ) {
    const detail = details[changeId];
    const assessmentId = detail?.significance_assessment?.id;
    const reason = (significanceReviewReasons[changeId] ?? "").trim();
    const corrected = (significanceCorrections[changeId] ?? "").trim();
    const history = significanceReviewHistory[changeId];
    if (!assessmentId || !history) {
      setSignificanceReviewErrors((current) => ({ ...current, [changeId]: "We couldn’t load your earlier reviews. Refresh this page before continuing." }));
      return;
    }
    if (reason.length < 8) {
      setSignificanceReviewErrors((current) => ({ ...current, [changeId]: "Add a short reason before saving." }));
      return;
    }
    if (action === "correct" && corrected.length < 3) {
      setSignificanceReviewErrors((current) => ({ ...current, [changeId]: "Enter your corrected explanation before saving." }));
      return;
    }
    setSignificanceReviewSavingIds((current) => [...current, changeId]);
    setSignificanceReviewErrors((current) => { const next = { ...current }; delete next[changeId]; return next; });
    try {
      await createSignificanceAssessmentReview(assessmentId, {
        action,
        reason,
        ...(action === "correct" ? { corrected_interpretation: corrected } : {}),
        evidence_ids: detail.significance_assessment?.supporting_lcr_record_ids ?? [],
        expected_previous_review_id: history.reviews.length
          ? history.reviews[history.reviews.length - 1].id
          : null,
      }, personId);
      if (personIdRef.current !== personId) return;
      const refreshed = await getSignificanceAssessmentReviews(assessmentId, personId);
      if (personIdRef.current !== personId) return;
      setSignificanceReviewHistory((current) => ({ ...current, [changeId]: refreshed }));
      setSignificanceReviewReasons((current) => ({ ...current, [changeId]: "" }));
      setSignificanceCorrections((current) => ({ ...current, [changeId]: "" }));
    } catch {
      if (personIdRef.current === personId) {
        setSignificanceReviewErrors((current) => ({ ...current, [changeId]: "We couldn’t save your review. The suggested change has not been changed." }));
      }
    } finally {
      if (personIdRef.current === personId) {
        setSignificanceReviewSavingIds((current) => current.filter((id) => id !== changeId));
      }
    }
  }

  async function loadMoreChanges() {
    if (loadingMoreChanges || !hasMoreChanges) return;
    setLoadingMoreChanges(true);
    try {
      const nextOffset = changeOffset + 100;
      const rows = await listPersistedChanges(undefined, 100, nextOffset, personId);
      if (personIdRef.current !== personId) return;
      setChanges((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...rows.filter((item) => !known.has(item.id))];
      });
      setChangeOffset(nextOffset);
      setHasMoreChanges(rows.length === 100);
    } catch {
      if (personIdRef.current === personId) setWarning("Earlier care changes could not be loaded. Your Care Record has not been changed.");
    } finally {
      if (personIdRef.current === personId) setLoadingMoreChanges(false);
    }
  }

  async function loadMorePatterns() {
    if (loadingMorePatterns || !hasMorePatterns) return;
    setLoadingMorePatterns(true);
    try {
      const nextOffset = patternOffset + 100;
      const rows = await listPersistedPatterns(undefined, 100, nextOffset, personId);
      if (personIdRef.current !== personId) return;
      setPatterns((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...rows.filter((item) => !known.has(item.id))];
      });
      setPatternOffset(nextOffset);
      setHasMorePatterns(rows.length === 100);
    } catch {
      if (personIdRef.current === personId) setWarning("Earlier repeated changes could not be loaded. Your saved care information has not changed.");
    } finally {
      if (personIdRef.current === personId) setLoadingMorePatterns(false);
    }
  }

  async function refreshSavedAssessments() {
    if (refreshing) return;
    setRefreshing(true);
    setWarning(null);
    try {
      await reassessPersistedChangeIntelligence(personId);
      await refreshCideDecisions(false);
      if (personIdRef.current !== personId) return;
      const [changeRows, patternRows, situationRows] = await Promise.all([
        listPersistedChanges(undefined, 100, 0, personId), listPersistedPatterns(undefined, 100, 0, personId), listPersistedSituations(personId),
      ]);
      if (personIdRef.current !== personId) return;
      setChanges(changeRows);
      setPatterns(patternRows);
      setSituations(situationRows);
      setChangeOffset(0);
      setPatternOffset(0);
      setHasMoreChanges(changeRows.length === 100);
      setHasMorePatterns(patternRows.length === 100);
      setDetails({});
      setDetailErrors({});
      setPatternDetails({});
      setPatternDetailErrors({});
      setExpandedChangeId(null);
      setExpandedPatternId(null);
    } catch {
      if (personIdRef.current === personId) setWarning("SolenOS could not check for new changes. The last saved information is still shown.");
    } finally {
      if (personIdRef.current === personId) setRefreshing(false);
    }
  }

  function situationEvidenceIds(situation: PersistedSituation): string[] {
    const linkedChangeIds = new Set(situation.change_ids ?? []);
    const linkedPatterns = patterns.filter((pattern) => (situation.pattern_ids ?? []).includes(pattern.id));
    for (const pattern of linkedPatterns) {
      for (const changeId of pattern.change_ids ?? []) linkedChangeIds.add(changeId);
    }
    const linkedChanges = changes.filter((change) => linkedChangeIds.has(change.id));
    return [...new Set([
      ...(situation.signal_ids ?? []),
      ...linkedPatterns.flatMap((pattern) => pattern.event_ids ?? []),
      ...linkedChanges.flatMap((change) => change.evidence_ids ?? []),
    ].filter(Boolean))];
  }

  async function toggleSituationDetail(situationId: string) {
    if (expandedSituationIds.includes(situationId)) {
      setExpandedSituationIds((current) => current.filter((id) => id !== situationId));
      return;
    }
    setExpandedSituationIds((current) => [...current, situationId]);
    if (situationDetails[situationId]) return;
    setSituationDetailLoadingIds((current) => [...current, situationId]);
    try {
      const detail = await getPersistedSituationDetail(situationId, personId);
      if (personIdRef.current !== personId) return;
      setSituationDetails((current) => ({ ...current, [situationId]: detail }));
    } catch {
      if (personIdRef.current === personId) setWarning("The linked care records could not be loaded. The saved situation status has not changed.");
    } finally {
      if (personIdRef.current === personId) setSituationDetailLoadingIds((current) => current.filter((id) => id !== situationId));
    }
  }

  async function saveSituationState(situation: PersistedSituation) {
    const targetState = situationStates[situation.id] ?? (situation.state as SituationTrajectoryState);
    const reason = (situationReasons[situation.id] ?? "").trim();
    const evidenceIds = situationEvidenceIds(situation);
    if (!reason) {
      setWarning("Add a short reason before saving a care situation status.");
      return;
    }
    if (!evidenceIds.length) {
      setWarning("This situation has no linked notes and documents to support a status change.");
      return;
    }
    if (targetState === situation.state) return;
    setSituationTransitioningIds((current) => [...current, situation.id]);
    setWarning(null);
    try {
      await transitionSituationState(situation.id, targetState, reason, evidenceIds, personId);
      if (personIdRef.current !== personId) return;
      const [refreshed, refreshedDetail] = await Promise.all([
        listPersistedSituations(personId),
        getPersistedSituationDetail(situation.id, personId),
      ]);
      if (personIdRef.current !== personId) return;
      setSituations(refreshed);
      setSituationDetails((current) => ({ ...current, [situation.id]: refreshedDetail }));
      setSituationStates((current) => {
        const next = { ...current };
        delete next[situation.id];
        return next;
      });
      setSituationReasons((current) => ({ ...current, [situation.id]: "" }));
      setWarning(null);
      await refreshCideDecisions(true);
    } catch {
      if (personIdRef.current === personId) setWarning("The care situation status could not be saved. The previous saved status remains in place.");
    } finally {
      if (personIdRef.current === personId) setSituationTransitioningIds((current) => current.filter((id) => id !== situation.id));
    }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setWarning(null);
    setChanges([]);
    setCideDecisions([]);
    setCideError(null);
    setCidePartialWarning(false);
    setCideLoading(false);
    setCideSavingIds([]);
    setPatterns([]);
    setSituations([]);
    setChangeOffset(0);
    setPatternOffset(0);
    setHasMoreChanges(false);
    setHasMorePatterns(false);
    setDetails({});
    setSignificanceReviewHistory({});
    setSignificanceReviewReasons({});
    setSignificanceCorrections({});
    setSignificanceReviewErrors({});
    setSignificanceReviewSavingIds([]);
    setPatternDetails({});
    setSituationDetails({});
    setExpandedSituationIds([]);
    setSituationStates({});
    setSituationReasons({});
    setRefreshing(false);
    setTransitioningIds([]);
    setSituationTransitioningIds([]);
    setSituationDetailLoadingIds([]);
    setLoadingMoreChanges(false);
    setLoadingMorePatterns(false);    async function load() {
      try {
        const [changeRows, patternRows, situationRows] = await Promise.all([
        listPersistedChanges(undefined, 100, 0, personId), listPersistedPatterns(undefined, 100, 0, personId), listPersistedSituations(personId),
      ]);
        if (!active) return;
        setChanges(changeRows);
        setPatterns(patternRows);
        setSituations(situationRows);
        await refreshCideDecisions(false);
        if (!active) return;
        setSituationStates({});
        setSituationReasons({});
        setChangeOffset(0);
        setPatternOffset(0);
        setHasMoreChanges(changeRows.length === 100);
        setHasMorePatterns(patternRows.length === 100);
      } catch (reason: unknown) {
        if (!active) return;
        setError(caregiverSafeErrorMessage());
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();

    return () => { active = false; };
  }, [personId, refreshCideDecisions]);

  // Daily Care dispatches this event only after its durable worker has finished
  // persisting the capture and its backend change assessments. Refresh the saved
  // projection here; do not trigger a second reconciliation from the browser.
  useEffect(() => {
    let active = true;
    async function refreshAfterSavedCareUpdate() {
      if (!active || personIdRef.current !== personId) return;
      setRefreshing(true);
      try {
        const [changeRows, patternRows, situationRows] = await Promise.all([
          listPersistedChanges(undefined, 100, 0, personId),
          listPersistedPatterns(undefined, 100, 0, personId),
          listPersistedSituations(personId),
        ]);
        if (!active || personIdRef.current !== personId) return;
        setChanges(changeRows);
        setPatterns(patternRows);
        setSituations(situationRows);
        await refreshCideDecisions(false);
        if (!active || personIdRef.current !== personId) return;
        setChangeOffset(0);
        setPatternOffset(0);
        setHasMoreChanges(changeRows.length === 100);
        setHasMorePatterns(patternRows.length === 100);
        setDetails({});
        setDetailErrors({});
        setPatternDetails({});
        setPatternDetailErrors({});
        setSituationDetails({});
        setSituationStates({});
        setSituationReasons({});
        setSituationDetailLoadingIds([]);
        setExpandedChangeId(null);
        setExpandedPatternId(null);
        setExpandedSituationIds([]);
        setWarning(null);
      } catch {
        if (active && personIdRef.current === personId) {
          setWarning("The care update was saved, but the latest changes could not be loaded. The previous saved information is still shown.");
        }
      } finally {
        if (active && personIdRef.current === personId) setRefreshing(false);
      }
    }
    window.addEventListener("careRecordUpdated", refreshAfterSavedCareUpdate);
    return () => {
      active = false;
      window.removeEventListener("careRecordUpdated", refreshAfterSavedCareUpdate);
    };
  }, [personId, refreshCideDecisions]);

  const prioritizedCideDecisions = [...cideDecisions].sort((left, right) => {
    const priority = (urgency: string) => {
      if (urgency === "immediate") return 0;
      if (urgency === "prompt") return 1;
      if (urgency === "routine") return 2;
      return 3;
    };
    const urgencyDifference = priority(left.urgency) - priority(right.urgency);
    if (urgencyDifference !== 0) return urgencyDifference;
    return new Date(right.created_at).getTime() - new Date(left.created_at).getTime();
  });

  return (
    <section className="lcr-record-section" aria-labelledby="change-intelligence-heading">
      <div className="lcr-section-heading">
        <div>
          <p className="lcr-eyebrow">CHANGES IN CARE OVER TIME</p>
          <h2 id="change-intelligence-heading">Changes and patterns</h2>
        </div>
        <button
          type="button"
          className="lcr-text-action"
          disabled={refreshing || loading}
          onClick={() => void refreshSavedAssessments()}
        >
          {refreshing ? "Checking for updates…" : "Check for updates"}
        </button>
      </div>
      {loading ? <p role="status" className="panel-muted">Loading care changes…</p> : null}
      {cideError ? <p role="alert" className="panel-muted">{cideError}</p> : null}
      {cideEmergencyWarning ? (
        <p role="alert" className="panel-muted">SolenOS could not check every saved care record for urgent warning signs. This is not a clear result. Do not wait for SolenOS if you think the person may be in immediate danger; contact local emergency services or seek urgent medical help.</p>
      ) : null}
      {cidePartialWarning && !cideEmergencyWarning ? (
        <p role="status" className="panel-muted">SolenOS could not review every saved care record in this check. The findings shown may not include everything.</p>
      ) : null}
      {cideLoading && cideDecisions.length === 0 ? <p role="status" className="panel-muted">Checking saved care information…</p> : null}
      {cideDecisions.length > 0 ? (
        <div className="space-y-3" aria-label="Care decisions">
          <h3>What may need attention</h3>
          {prioritizedCideDecisions.map((decision) => {
            const urgent = decision.classification === "immediate_safety_concern";
            const saving = cideSavingIds.includes(decision.id);
            const sourceSnapshot = decision.source_snapshot ?? {};
            const evidenceRecords = Array.isArray(sourceSnapshot.evidence_records) ? sourceSnapshot.evidence_records : [];
            const emergencyRecords = Array.isArray(sourceSnapshot.source_records) ? sourceSnapshot.source_records : [];
            const supportingRecords = evidenceRecords.length > 0 ? evidenceRecords : emergencyRecords;
            return (
              <article
                key={decision.id}
                className={urgent ? "rounded-lg border-2 border-red-700 bg-red-50 p-4 text-slate-950 space-y-3" : "rounded-lg border border-[var(--lcr-border)] p-4 space-y-3"}
                role={urgent ? "alert" : "group"}
                aria-live={urgent ? "assertive" : "polite"}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-semibold">{caregiverSafeAssistantText(decision.title) ?? "Care finding"}</h4>
                  <span className="text-sm">{cideClassificationLabel(decision.classification)}</span>
                  <span className="text-sm font-semibold">{cideUrgencyLabel(decision.urgency)}</span>
                </div>
                {decision.decision_text ? <p>{caregiverSafeChangeText(decision.decision_text) ?? "SolenOS found information that may need review."}</p> : null}
                {decision.recommended_action ? (
                  <p className={urgent ? "font-semibold" : ""}>
                    {caregiverSafeChangeText(decision.recommended_action) ?? "Review the supporting care information before deciding what to do next."}
                  </p>
                ) : null}
                {cideSafetyStatusSummary(decision) ? (
                  <p role="status" className="text-sm font-medium">{cideSafetyStatusSummary(decision)}</p>
                ) : null}
                {decision.escalation_reason ? <p className="text-sm">{caregiverSafeChangeText(decision.escalation_reason)}</p> : null}
                {supportingRecords.length > 0 ? (
                  <details>
                    <summary>Supporting observations ({supportingRecords.length})</summary>
                    <ul className="space-y-2">
                      {supportingRecords.map((record, index) => {
                        const item = record as Record<string, unknown>;
                        const provenance = item.source_provenance && typeof item.source_provenance === "object"
                          ? item.source_provenance as Record<string, unknown>
                          : {};
                        const excerpt = typeof item.source_excerpt === "string"
                          ? item.source_excerpt
                          : typeof item.source_text_excerpt === "string" ? item.source_text_excerpt : "";
                        const reportedBy = caregiverSafeGeneratedText(typeof item.reported_by === "string" && item.reported_by.trim()
                          ? item.reported_by
                          : typeof provenance.reported_by_label === "string" && provenance.reported_by_label.trim()
                            ? provenance.reported_by_label
                            : typeof provenance.reported_by_caregiver_id === "string" ? "Caregiver identity recorded" : "");
                        const firstNoticedBy = caregiverSafeGeneratedText(typeof provenance.observer_label === "string" && provenance.observer_label.trim()
                          ? provenance.observer_label
                          : typeof provenance.observer_caregiver_id === "string" ? "Caregiver identity recorded" : "");
                        const savedBy = caregiverSafeGeneratedText(typeof provenance.recorded_by_label === "string" && provenance.recorded_by_label.trim()
                          ? provenance.recorded_by_label
                          : typeof provenance.recorded_by_caregiver_id === "string" ? "Caregiver identity recorded" : "");
                        const occurredAt = typeof item.occurred_at === "string" ? item.occurred_at : "";
                        const sourceType = typeof item.record_type === "string" ? item.record_type : String(item.source_type ?? "care record");
                        return (
                          <li key={decision.id + "-source-" + index}>
                            <p>{caregiverSafeChangeText(excerpt) ?? "A supporting care record is linked."}</p>
                            <p className="text-sm">
                              {sourceType === "evidence" ? "Care note" : sourceType === "care_statement" ? "Care statement" : sourceType === "care_event" ? "Care update" : sourceType.replace(/_/g, " ")}
                              {reportedBy ? " · Reported by " + reportedBy : ""}
                              {firstNoticedBy ? " · First noticed by " + firstNoticedBy : ""}
                              {savedBy ? " · Saved by " + savedBy : ""}
                              {occurredAt && !Number.isNaN(new Date(occurredAt).getTime()) ? " · " + new Date(occurredAt).toLocaleString() : ""}
                            </p>
                            {item.eligible === false ? <p className="text-sm">This record is no longer used to support the current finding.</p> : null}
                          </li>
                        );
                      })}
                    </ul>
                    {sourceSnapshot.evidence_records_truncated === true || sourceSnapshot.source_records_truncated === true ? (
                      <p className="text-sm">Showing a limited set of linked records. Additional records remain in the Care Record.</p>
                    ) : null}
                  </details>
                ) : null}
                {decision.known_information?.length ? (
                  <details>
                    <summary>What is known so far</summary>
                    <ul className="list-disc pl-5">
                      {decision.known_information.map((item, index) => <li key={decision.id + "-known-" + index}>{caregiverSafeChangeText(item) ?? "A care detail was recorded."}</li>)}
                    </ul>
                  </details>
                ) : null}
                {(decision.missing_information?.length || decision.conflicting_information?.length) ? (
                  <details>
                    <summary>What is still unknown</summary>
                    {decision.missing_information?.length ? (
                      <ul className="list-disc pl-5">
                        {decision.missing_information.map((item, index) => <li key={decision.id + "-missing-" + index}>{caregiverSafeChangeText(item) ?? "More information is needed."}</li>)}
                      </ul>
                    ) : null}
                    {decision.conflicting_information?.length ? (
                      <ul className="list-disc pl-5">
                        {decision.conflicting_information.map((item, index) => <li key={decision.id + "-conflict-" + index}>{caregiverSafeChangeText(item) ?? "Some reports do not agree."}</li>)}
                      </ul>
                    ) : null}
                  </details>
                ) : null}
                {decision.outcomes?.length ? (
                  <details>
                    <summary>Earlier updates ({decision.outcomes.length})</summary>
                    <ul className="space-y-2">
                      {decision.outcomes.map((outcome) => (
                        <li key={outcome.id}>
                          <strong>{cideOutcomeLabel(outcome.outcome_status)}</strong>
                          <p className="text-sm">{outcome.observed_at ? new Date(outcome.observed_at).toLocaleString() : new Date(outcome.created_at).toLocaleString()}</p>
                          {outcome.description ? <p>{caregiverSafeChangeText(outcome.description) ?? "An update was recorded."}</p> : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : <p className="text-sm">No response or follow-up has been recorded yet.</p>}
                <section className="space-y-2" aria-label="Decision progress">
                  <p className="text-sm">
                    {decision.lifecycle?.status === "resolved"
                      ? "You marked this concern as resolved. This records your update; it does not confirm a medical resolution."
                      : decision.lifecycle?.status === "partially_resolved"
                        ? "You marked part of this concern as addressed. The remaining concern stays on record."
                        : decision.lifecycle?.status === "reopened"
                          ? "This concern has been reopened for review."
                          : "This concern is still open."}
                  </p>
                  <label className="block text-sm">
                    <span>Explain what has changed before updating this concern</span>
                    <textarea
                      className="mt-1 w-full"
                      rows={2}
                      value={cideLifecycleReasons[decision.id] ?? ""}
                      onChange={(event) => setCideLifecycleReasons((current) => ({ ...current, [decision.id]: event.target.value }))}
                      maxLength={4000}
                      placeholder="For example, what was checked, what remains, or why it needs to be reviewed again."
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {decision.lifecycle?.status === "resolved" || decision.lifecycle?.status === "partially_resolved" ? (
                      <button
                        type="button"
                        className="lcr-text-action"
                        disabled={saving || !(cideLifecycleReasons[decision.id] ?? "").trim()}
                        onClick={() => void saveCideOutcome(decision, "decision_reopened", "reopened", cideLifecycleReasons[decision.id])}
                      >Reopen this concern</button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="lcr-text-action"
                          disabled={saving || !(cideLifecycleReasons[decision.id] ?? "").trim() || !decision.evidence_ids?.length}
                          onClick={() => void saveCideOutcome(decision, "decision_partially_resolved", "partially_resolved", cideLifecycleReasons[decision.id], decision.evidence_ids)}
                        >Mark partly addressed</button>
                        <button
                          type="button"
                          className="lcr-text-action"
                          disabled={saving || !(cideLifecycleReasons[decision.id] ?? "").trim() || !decision.evidence_ids?.length}
                          onClick={() => void saveCideOutcome(decision, "decision_resolved", "resolved", cideLifecycleReasons[decision.id], decision.evidence_ids)}
                        >Mark resolved</button>
                      </>
                    )}
                  </div>
                  {!decision.evidence_ids?.length && decision.lifecycle?.status !== "resolved" && decision.lifecycle?.status !== "partially_resolved" ? (
                    <p className="text-xs">A saved care record must be linked before this concern can be marked resolved. Add or link the supporting information first.</p>
                  ) : null}
                </section>
                {decision.classification === "immediate_safety_concern" ? (
                  <details>
                    <summary>Update the person's current safety status</summary>
                    <p className="text-sm">This records what you know now. It does not replace emergency guidance or professional medical advice.</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "safety_status_checked", "happening_now")}>This is happening now</button>
                      <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "safety_status_checked", "not_happening_now")}>This is no longer happening</button>
                      <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "safety_status_checked", "emergency_services_contacted")}>Emergency services have been contacted</button>
                      <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "safety_status_checked", "unknown")}>I'm not sure</button>
                    </div>
                  </details>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "caregiver_response", "acknowledged")}>I've reviewed this</button>
                  <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "action_planned", "planned")}>We're planning to act</button>
                  <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "action_taken", "completed")}>We've taken action</button>
                  <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "caregiver_response", "unable_to_act")}>We couldn't act yet</button>
                </div>
                <details>
                  <summary>What happened next?</summary>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "outcome_observed", "improved")}>The situation improved</button>
                    <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "outcome_observed", "worsened")}>The situation got worse</button>
                    <button type="button" className="lcr-text-action" disabled={saving} onClick={() => void saveCideOutcome(decision, "outcome_observed", "unchanged")}>No change yet</button>
                  </div>
                  <p className="text-xs">This records what was reported afterwards. It does not prove what caused the change.</p>
                </details>
                <p className="text-xs">Based on saved care information. This is not a diagnosis, and SolenOS does not assume an action has happened until it is recorded.</p>
              </article>
            );
          })}
        </div>
      ) : null}

      {warning ? <p role="status" className="panel-muted">{warning}</p> : null}
      {error ? (
        <p role="alert" className="panel-muted">
          Care changes could not be loaded right now. Your saved information is still here. We have not drawn a conclusion from this.
        </p>
      ) : null}
      {!loading && !error && changes.length === 0 && patterns.length === 0 && situations.length === 0 ? (
        <p className="panel-muted">
          There is not enough saved information to show changes or patterns yet. This does not mean nothing changed.
        </p>
      ) : null}
      {changes.length > 0 ? (
        <div className="lcr-timeline">
          {changes.map((change) => (
            <article key={change.id} className="lcr-timeline-item">
              <span className="lcr-timeline-marker" aria-hidden="true">↔</span>
              <div className="lcr-timeline-content">
                <div className="lcr-entry-heading">
                  <h3>{caregiverChangeLabel(change)}</h3>
                  <span>{change.is_active ? caregiverStatusLabel(change.confirmation_status) ?? "Needs review" : "Earlier review"}</span>
                  {change.significance_verdict ? <span>{caregiverStatusLabel(change.significance_verdict) ?? "Not reviewed"}</span> : null}
                </div>
                {change.explanation ? <p>{caregiverSafeChangeText(change.explanation) ?? "A possible change was found in the saved care information. Review the linked records before drawing a conclusion."}</p> : <p>{caregiverSafeChangeText(change.current_state) ?? "A possible change was found in the saved care information."}</p>}
                <p className="panel-muted">{formatWindow(change.comparison_window_start, change.comparison_window_end)}</p>
                <p className="panel-muted">
                  Based on {change.evidence_ids.length} saved care {change.evidence_ids.length === 1 ? "detail" : "details"}.
                </p>
                <p className="panel-muted">Some earlier care information may be missing. That does not mean the event did not happen.</p>
                <button type="button" className="lcr-text-action" onClick={() => void toggleEvidence(change.id)} aria-expanded={expandedChangeId === change.id}>
                  {expandedChangeId === change.id ? "Hide notes and documents" : "See the notes and documents"} <span aria-hidden="true">→</span>
                </button>
                {expandedChangeId === change.id && detailErrors[change.id] ? <p role="alert" className="panel-muted">{detailErrors[change.id]}</p> : null}
                {expandedChangeId === change.id && details[change.id] ? (
                  <div>
                    <label>
                      <span>Why do you agree or disagree with this change?</span>
                      <textarea
                        value={confirmationReasons[change.id] ?? ""}
                        onChange={(event) => setConfirmationReasons((current) => ({ ...current, [change.id]: event.target.value }))}
                        rows={2}
                        maxLength={2000}
                      />
                    </label>
                    {change.is_active ? (
                      <div className="lcr-inline-actions">
                        {["confirmed", "rejected", "inconclusive", "resolved"].includes(change.confirmation_status) ? (
                          <>
                            <button type="button" disabled={transitioningIds.includes(change.id)} onClick={() => void changeStatus(change.id, "awaiting_confirmation")}>Review again</button>
                            {change.confirmation_status === "confirmed" &&
                              ["cessation", "disappearance"].includes(change.change_type) &&
                              change.baseline_coverage_status === "covered" &&
                              change.current_coverage_status === "covered" ? (
                              <button
                                type="button"
                                disabled={transitioningIds.includes(change.id) || !(confirmationReasons[change.id] ?? "").trim() || (details[change.id].evidence.length + details[change.id].assertions.length + details[change.id].observations.length === 0)}
                                onClick={() => void changeStatus(change.id, "resolved")}
                              >
                                Mark as no longer happening
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <button type="button" disabled={transitioningIds.includes(change.id) || !(confirmationReasons[change.id] ?? "").trim() || (details[change.id].evidence.length + details[change.id].assertions.length + details[change.id].observations.length === 0)} onClick={() => void changeStatus(change.id, "confirmed")}>This change is correct</button>
                            <button type="button" disabled={transitioningIds.includes(change.id) || !(confirmationReasons[change.id] ?? "").trim()} onClick={() => void changeStatus(change.id, "rejected")}>This change is not right</button>
                            <button type="button" disabled={transitioningIds.includes(change.id) || !(confirmationReasons[change.id] ?? "").trim()} onClick={() => void changeStatus(change.id, "inconclusive")}>I can’t confirm this</button>
                            {["cessation", "disappearance"].includes(change.change_type) &&
                              change.baseline_coverage_status === "covered" &&
                              change.current_coverage_status === "covered" ? (
                              <button
                                type="button"
                                disabled={transitioningIds.includes(change.id) || !(confirmationReasons[change.id] ?? "").trim() || (details[change.id].evidence.length + details[change.id].assertions.length + details[change.id].observations.length === 0)}
                                onClick={() => void changeStatus(change.id, "resolved")}
                              >
                                Mark as no longer happening
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    ) : (
                      <p className="panel-muted">This earlier review is kept in your care history and is no longer active.</p>
                    )}
                    {details[change.id].evidence.length === 0 && details[change.id].assertions.length === 0 && details[change.id].observations.length === 0 ? (
                      <p className="panel-muted">The notes or documents behind this change could not be loaded.</p>
                    ) : null}
                    {details[change.id].evidence.map((source) => (
                      <article key={source.id}>
                        <strong>{caregiverSourceText(source.title) ?? "Saved care update"}</strong>
                        <p>{caregiverSourceText(source.description) ?? "No further details are available."}</p>
                        <p className="panel-muted">{formatChangeEvidenceTime(source)} · {caregiverStatusLabel(source.status) ?? "Status not available"}</p>
                      </article>
                    ))}
                    {details[change.id].assertions.map((source) => (
                      <article key={source.id}>
                        <strong>{caregiverSafeAssistantText(source.field) ?? "Care detail"}: {caregiverSafeAssistantText(source.asserted_value) ?? "Saved care detail"}</strong>
                        <p>{caregiverSourceText(source.source_text ?? source.source_label) ?? "The original report is saved."}</p>
                        <p className="panel-muted">What we know: {caregiverInformationLabel(source.epistemic_state) ?? "Caregiver report"} · Has this been checked? {caregiverStatusLabel(source.assertion_status) ?? "Not checked"} · {source.observed_at ? new Date(source.observed_at).toLocaleString() : "Time not recorded"}</p>
                      </article>
                    ))}
                    {details[change.id].observations.map((source) => (
                      <article key={source.id}>
                        <strong>{caregiverSafeAssistantText(source.subject_label) ?? "Care detail"} · {caregiverSafeAssistantText(source.attribute) ?? "Recorded detail"}: {caregiverSafeAssistantText(source.normalized_value ?? source.value_text) ?? "Value not recorded"}{source.units ? ` ${source.units}` : ""}</strong>
                        <p>{caregiverSourceText(source.source_passage) ?? "The original wording is saved."}</p>
                        <p className="panel-muted">{caregiverInformationLabel(source.epistemic_status) ?? "Caregiver report"} · {source.observed_at ? new Date(source.observed_at).toLocaleString() : "Time not recorded"}</p>
                        {source.negated || source.hedge_marker || source.ambiguity_note ? (
                          <p className="panel-muted">{source.negated ? "The original report says this did not happen. " : ""}{source.hedge_marker ? "The original report expressed uncertainty. " : ""}{caregiverSourceText(source.ambiguity_note) ?? ""}</p>
                        ) : null}
                      </article>
                    ))}
                    {details[change.id].confirmation_history.length > 0 ? (
                      <div>
                        <strong>Review history</strong>
                        <ul>{details[change.id].confirmation_history.map((entry) => <li key={entry.id}>{caregiverStatusLabel(entry.previous_status) ?? "Previous review"} → {caregiverStatusLabel(entry.new_status) ?? "Updated review"}: {caregiverSourceText(entry.reason) ?? "No explanation recorded"} ({new Date(entry.created_at).toLocaleString()})</li>)}</ul>
                      </div>
                    ) : null}
                    {details[change.id].significance_assessment?.id ? (
                      <section className="mt-4 rounded-lg border p-3 space-y-3" aria-label="Review why this change may matter">
                        <div>
                          <strong>Review why this change may matter</strong>
                          <p className="panel-muted">This saves your feedback about why this change may matter. It does not change the original care notes or make a suggestion a confirmed fact.</p>
                        </div>
                        {significanceReviewHistory[change.id] ? (
                          <>
                            <p className="panel-muted">Your last review: {caregiverStatusLabel(significanceReviewHistory[change.id].review_status) ?? "Review saved"}</p>
                            {significanceReviewHistory[change.id].reviews.map((review) => (
                              <article key={review.id} className="border-t pt-2">
                                <strong>{caregiverReviewActionLabel(review.action)}</strong>
                                <p>{caregiverSourceText(review.reason) ?? "No explanation recorded."}</p>
                                {review.corrected_interpretation ? <p>{caregiverSourceText(review.corrected_interpretation)}</p> : null}
                                <p className="panel-muted">{new Date(review.created_at).toLocaleString()}</p>
                              </article>
                            ))}
                            {significanceReviewHistory[change.id].review_history_truncated ? <p className="panel-muted">Not all earlier reviews are shown here.</p> : null}
                          </>
                        ) : <p className="panel-muted">Loading your earlier reviews…</p>}
                        {significanceReviewHistory[change.id]?.assessment_active ? (
                          <>
                            <label>
                              <span>What should SolenOS know about this suggestion?</span>
                              <textarea
                                rows={2}
                                maxLength={2000}
                                value={significanceReviewReasons[change.id] ?? ""}
                                onChange={(event) => setSignificanceReviewReasons((current) => ({ ...current, [change.id]: event.target.value }))}
                              />
                            </label>
                            <label>
                              <span>Your corrected explanation (only if you are correcting it)</span>
                              <textarea
                                rows={2}
                                maxLength={3000}
                                value={significanceCorrections[change.id] ?? ""}
                                onChange={(event) => setSignificanceCorrections((current) => ({ ...current, [change.id]: event.target.value }))}
                              />
                            </label>
                            <div className="lcr-inline-actions">
                              <button type="button" disabled={significanceReviewSavingIds.includes(change.id)} onClick={() => void saveSignificanceReview(change.id, "acknowledge")}>I have reviewed this</button>
                              <button type="button" disabled={significanceReviewSavingIds.includes(change.id)} onClick={() => void saveSignificanceReview(change.id, "dispute")}>I disagree</button>
                              <button type="button" disabled={significanceReviewSavingIds.includes(change.id)} onClick={() => void saveSignificanceReview(change.id, "follow_up")}>Needs follow-up</button>
                              <button type="button" disabled={significanceReviewSavingIds.includes(change.id)} onClick={() => void saveSignificanceReview(change.id, "correct")}>Save correction</button>
                            </div>
                            {significanceReviewSavingIds.includes(change.id) ? <p role="status" className="panel-muted">Saving your review…</p> : null}
                          </>
                        ) : <p className="panel-muted">This is an earlier review. You can still read it, but you cannot add a new review because a newer version has replaced it.</p>}
                        {significanceReviewErrors[change.id] ? <p role="alert" className="panel-muted">{significanceReviewErrors[change.id]}</p> : null}
                      </section>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {hasMoreChanges ? (
        <button type="button" className="lcr-text-action" disabled={loadingMoreChanges} onClick={() => void loadMoreChanges()}>
          {loadingMoreChanges ? "Loading earlier changes…" : "Load earlier changes"}
        </button>
      ) : null}
      {patterns.length > 0 ? (
        <div className="lcr-timeline">
          {patterns.map((pattern) => (
            <article key={pattern.id} className="lcr-timeline-item">
              <span className="lcr-timeline-marker" aria-hidden="true">↻</span>
              <div className="lcr-timeline-content">
                <div className="lcr-entry-heading">
                  <h3>{caregiverStatusLabel(pattern.pattern_type) ?? "Repeated change"}</h3>
                  <span>{pattern.is_active ? caregiverStatusLabel(pattern.pattern_strength) ?? "Not rated yet" : "Earlier pattern"}</span>
                </div>
                <p>When this happened: {formatWindow(pattern.temporal_start, pattern.temporal_end)}.</p>
                <p className="panel-muted">
                  Based on {pattern.event_ids.length} care update(s).
                </p>
                {pattern.pattern_metrics?.source_history_truncated === true ? <p className="panel-muted">Earlier care updates may not all be included in this review.</p> : null}
                {pattern.alternative_interpretations?.length ? (
                  <ul>
                    {pattern.alternative_interpretations.slice(0, 3).map((item, index) => (
                      <li key={`${pattern.id}-limit-${index}`}>{caregiverSafeGeneratedText(item) ?? "Another explanation may be possible."}</li>
                    ))}
                  </ul>
                ) : null}
                <button type="button" className="lcr-text-action" onClick={() => void togglePatternEvidence(pattern.id)} aria-expanded={expandedPatternId === pattern.id}>
                  {expandedPatternId === pattern.id ? "Hide notes and updates" : "Review notes and updates"} <span aria-hidden="true">→</span>
                </button>
                {expandedPatternId === pattern.id && patternDetailErrors[pattern.id] ? <p role="alert" className="panel-muted">{patternDetailErrors[pattern.id]}</p> : null}
                {expandedPatternId === pattern.id && patternDetails[pattern.id] ? (
                  <div>
                    <strong>Related care updates</strong>
                    {patternDetails[pattern.id].events.length === 0 ? <p className="panel-muted">No matching care updates were found.</p> : null}
                    {patternDetails[pattern.id].events.map((source) => (
                      <article key={source.id}>
                        <strong>{caregiverSourceText(source.title) ?? "Saved care update"}</strong>
                        <p>{caregiverSourceText(source.description) ?? "No further details are available."}</p>
                        <p className="panel-muted">{formatChangeEvidenceTime(source)} · {caregiverStatusLabel(source.status) ?? "Status not available"}</p>
                      </article>
                    ))}
                    {patternDetails[pattern.id].changes.length > 0 ? (
                      <>
                        <strong>Related changes</strong>
                        {patternDetails[pattern.id].changes.map((change) => (
                          <article key={change.id}>
                            <strong>{caregiverStatusLabel(change.change_type) ?? "Care change"} · {caregiverStatusLabel(change.change_direction) ?? "Direction not recorded"}</strong>
                            <p>{caregiverSafeChangeText(change.explanation) ?? "A change was recorded in the care history."}</p>
                            <p className="panel-muted">{caregiverStatusLabel(change.confirmation_status) ?? "Needs review"} · {change.evidence_ids.length} saved care {change.evidence_ids.length === 1 ? "detail" : "details"}</p>
                          </article>
                        ))}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {hasMorePatterns ? (
        <button type="button" className="lcr-text-action" disabled={loadingMorePatterns} onClick={() => void loadMorePatterns()}>
          {loadingMorePatterns ? "Loading earlier patterns…" : "Load earlier changes"}
        </button>
      ) : null}
      {situations.length > 0 ? (
        <div className="lcr-subsection">
          <h3>Care situations</h3>
          <p className="panel-muted">These updates were shared by a caregiver. They are not medical conclusions.</p>
          <div className="lcr-timeline">
            {situations.map((situation) => {
              const evidenceIds = situationEvidenceIds(situation);
              const selectedState = situationStates[situation.id] ?? (situation.state as SituationTrajectoryState);
              const situationDetail = situationDetails[situation.id];
              const allowedStates: SituationTrajectoryState[] = situation.state === "resolved"
                ? ["active"]
                : (["active", "worsening", "improving", "resolved", "unknown"] as SituationTrajectoryState[])
                    .filter((state) => state !== situation.state);
              const savedStateHistory = situation.context?.state_history ?? situationDetail?.state_history;
              const stateHistory = Array.isArray(savedStateHistory)
                ? savedStateHistory as Array<Record<string, unknown>>
                : [];
              return (
                <article key={situation.id} className="lcr-timeline-item">
                  <span className="lcr-timeline-marker" aria-hidden="true">◎</span>
                  <div className="lcr-timeline-content">
                    <div className="lcr-entry-heading">
                      <h3>{caregiverSafeAssistantText(situation.title) ?? "Saved care situation"}</h3>
                      <span>{caregiverSituationStateLabel(situation.state) ?? caregiverStatusLabel(situation.state) ?? "Needs review"}</span>
                    </div>
                    <p>{caregiverSafeChangeText(situation.description ?? situation.explanation) ?? "This care topic is based on saved information."}</p>
                    <p className="panel-muted">
                      {formatWindow(situation.temporal_start, situation.temporal_end)} · {evidenceIds.length} linked note(s) or document(s)
                    </p>
                    <button
                      type="button"
                      className="lcr-text-action"
                      disabled={situationDetailLoadingIds.includes(situation.id)}
                      onClick={() => void toggleSituationDetail(situation.id)}
                    >
                      {situationDetailLoadingIds.includes(situation.id)
                        ? "Loading related notes and documents…"
                        : expandedSituationIds.includes(situation.id)
                          ? "Hide related notes and documents"
                          : "Review related notes and documents"}
                    </button>
                    {expandedSituationIds.includes(situation.id) ? (
                      <div className="lcr-evidence-list">
                        {situationDetailLoadingIds.includes(situation.id) ? (
                          <p className="panel-muted">Loading notes and documents…</p>
                        ) : situationDetail && situationDetail.source_records.length > 0 ? (
                          situationDetail.source_records.map((record) => (
                            <article key={record.source_type + ":" + record.id} className="lcr-evidence-item">
                              <div className="lcr-entry-heading">
                                <strong>{caregiverSourceText(record.title) ?? "Saved care record"}</strong>
                                <span>{caregiverStatusLabel(record.status) ?? "Recorded"}</span>
                              </div>
                              <p className="panel-muted">
                                {caregiverSafeGeneratedText(record.source_label) || "Saved note or document"}
                                {record.occurred_at || record.recorded_at
                                  ? " · " + formatChangeEvidenceTime(record)
                                  : ""}
                              </p>
                              {record.excerpt ? (
                                <p>{caregiverSourceText(record.excerpt) || "The original wording could not be displayed."}</p>
                              ) : null}
                              {record.epistemic_status ? (
                                <p className="panel-muted">
                                  What was shared: {caregiverStatusLabel(record.epistemic_status) ?? "Reported"}
                                </p>
                              ) : null}
                              {record.negated ? <p className="panel-muted">Recorded as not present</p> : null}
                              {record.hedge_marker || record.ambiguity_note ? (
                                <p className="panel-muted">This information needs to be checked before we treat it as a confirmed change.</p>
                              ) : null}
                            </article>
                          ))
                        ) : (
                          <p className="panel-muted">No notes or documents are linked to this care topic yet.</p>
                        )}
                      </div>
                    ) : null}
                    {situation.is_active && situation.state !== "evolved" ? (
                      <div>
                        <label>
                          <span>Status you reported</span>
                          <select
                            value={selectedState}
                            onChange={(event) => setSituationStates((current) => ({
                              ...current,
                              [situation.id]: event.target.value as SituationTrajectoryState,
                            }))}
                          >
                            <option value={situation.state}>
                              {caregiverSituationStateLabel(situation.state) ?? caregiverStatusLabel(situation.state) ?? "Current status"} (current)
                            </option>
                            {allowedStates.map((state) => (
                              <option key={state} value={state}>{caregiverSituationStateLabel(state) ?? caregiverStatusLabel(state) ?? state}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>Why are you changing this?</span>
                          <textarea
                            value={situationReasons[situation.id] ?? ""}
                            onChange={(event) => setSituationReasons((current) => ({
                              ...current,
                              [situation.id]: event.target.value,
                            }))}
                            rows={2}
                            maxLength={1200}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={
                            situationTransitioningIds.includes(situation.id) ||
                            selectedState === situation.state ||
                            !(situationReasons[situation.id] ?? "").trim() ||
                            evidenceIds.length === 0
                          }
                          onClick={() => void saveSituationState(situation)}
                        >
                          {situationTransitioningIds.includes(situation.id) ? "Saving status…" : "Save status"}
                        </button>
                      </div>
                    ) : (
                      <p className="panel-muted">This earlier situation is kept for history and cannot be changed.</p>
                    )}
                    {stateHistory.length > 0 ? (
                      <details>
                        <summary>Earlier updates ({stateHistory.length})</summary>
                        <ul>
                          {stateHistory.map((entry, index) => (
                            <li key={situation.id + "-state-" + index}>
                              <strong>{caregiverSituationStateLabel(String(entry.new_state ?? "")) ?? caregiverStatusLabel(String(entry.new_state ?? "")) ?? "Status updated"}</strong>
                              <p className="panel-muted">
                                {entry.recorded_at ? new Date(String(entry.recorded_at)).toLocaleString() : "Time not recorded"}
                              </p>
                              <p>{caregiverSafeChangeText(String(entry.reason ?? "")) ?? "A caregiver recorded a status update."}</p>
                              <p className="panel-muted">
                                {Array.isArray(entry.evidence_ids) ? entry.evidence_ids.length : 0} related {Array.isArray(entry.evidence_ids) && entry.evidence_ids.length === 1 ? "note or document" : "notes or documents"}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
