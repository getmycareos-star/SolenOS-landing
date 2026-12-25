import { getJSON, getPersonId, postJSON } from "./client";

export type CoverageStatus = "covered" | "partial" | "uncovered" | "unknown";

export type ObservationCoverageRecord = {
  id: string;
  person_id: string;
  subject_type: string;
  subject_id?: string | null;
  supersedes_coverage_id?: string | null;
  window_start: string;
  window_end: string;
  coverage_status: CoverageStatus;
  source_evidence_ids: string[];
  rationale: string;
  recorded_by_caregiver_id: string;
  created_at: string;
};

export type CoverageAssessment = {
  person_id: string;
  subject_type: string;
  subject_id?: string | null;
  window_start: string;
  window_end: string;
  coverage_status: CoverageStatus;
  covered_seconds: number;
  window_seconds: number;
  coverage_fraction: number | null;
  records: ObservationCoverageRecord[];
  history_records: ObservationCoverageRecord[];
  limitations: string[];
};

export type PersistedChange = {
  id: string;
  person_id: string;
  subject_type: string;
  subject_id: string;
  change_type: string;
  change_direction: string;
  previous_state: string | null;
  current_state: string | null;
  comparison_window_start: string | null;
  comparison_window_end: string | null;
  confidence: number | null;
  significance_verdict?: "meaningful_candidate" | "not_meaningful" | "insufficient_evidence" | null;
  attention_candidate?: boolean;
  follow_up_candidate?: boolean;
  baseline_coverage_status?: CoverageStatus | null;
  current_coverage_status?: CoverageStatus | null;
  baseline_coverage_fraction?: number | null;
  current_coverage_fraction?: number | null;
  evidence_ids: string[];
  explanation: string | null;
  confirmation_status: string;
  significance_assessment_id?: string | null;
  is_active: boolean;
};

export type PersistedPattern = {
  id: string;
  person_id: string;
  subject_type: string;
  subject_id: string;
  pattern_type: string;
  pattern_strength: string;
  event_ids: string[];
  change_ids: string[] | null;
  temporal_start: string;
  temporal_end: string;
  confidence: number | null;
  alternative_interpretations: Array<string | Record<string, unknown>> | null;
  pattern_metrics?: Record<string, unknown> | null;
  is_active: boolean;
};

export type PersistedSituation = {
  id: string;
  person_id: string;
  situation_type: string;
  state: string;
  title: string;
  description: string | null;
  explanation: string | null;
  signal_ids: string[];
  signal_types: string[];
  temporal_start: string;
  temporal_end: string;
  pattern_ids: string[] | null;
  change_ids: string[] | null;
  context: Record<string, unknown> | null;
  is_active: boolean;
  superseded_by_situation_id: string | null;
};

export type SituationTrajectoryState = "active" | "worsening" | "improving" | "resolved" | "unknown";
export type SituationSourceRecord = {
  id: string;
  source_type: string;
  title: string;
  excerpt: string | null;
  occurred_at: string | null;
  recorded_at: string | null;
  time_provenance?: string | null;
  source_label: string | null;
  status: string | null;
  evidence_ids: string[];
  epistemic_status: string | null;
  negated: boolean | null;
  hedge_marker: string | null;
  ambiguity_note: string | null;
};

export type SituationDetail = {
  situation: PersistedSituation;
  source_records: SituationSourceRecord[];
  state_history: Array<Record<string, unknown>>;
};
function requirePersonId(requestedPersonId?: string): string {
  const activePersonId = getPersonId();
  if (!activePersonId) {
    throw new Error("A server-issued SolenOS care session is required before loading change intelligence.");
  }
  if (requestedPersonId !== undefined && requestedPersonId !== activePersonId) {
    throw new Error("The requested care record does not match the active caregiver session.");
  }
  return requestedPersonId ?? activePersonId;
}

export async function listPersistedChanges(
  subjectType?: string,
  limit = 100,
  offset = 0,
  requestedPersonId?: string,
): Promise<PersistedChange[]> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (subjectType) query.set("subject_type", subjectType);
  return await getJSON(`/change/changes/${personId}?${query.toString()}`) as PersistedChange[];
}

export async function listPersistedPatterns(
  subjectType?: string,
  limit = 100,
  offset = 0,
  requestedPersonId?: string,
): Promise<PersistedPattern[]> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (subjectType) query.set("subject_type", subjectType);
  return await getJSON(`/change/patterns/${personId}?${query.toString()}`) as PersistedPattern[];
}

export async function listPersistedSituations(requestedPersonId?: string): Promise<PersistedSituation[]> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await getJSON(`/change/situations/${personId}`) as PersistedSituation[];
}

export async function getPersistedSituationDetail(situationId: string, requestedPersonId?: string): Promise<SituationDetail> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await getJSON(`/change/situations/${personId}/${encodeURIComponent(situationId)}/detail`) as SituationDetail;
}

export async function transitionSituationState(
  situationId: string,
  state: SituationTrajectoryState,
  reason: string,
  evidenceIds: string[],
  requestedPersonId?: string,
): Promise<{ situation: PersistedSituation; previous_state: string; new_state: string }> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await postJSON(
    `/change/situations/${personId}/${encodeURIComponent(situationId)}/state`,
    { state, reason, evidence_ids: evidenceIds },
  ) as { situation: PersistedSituation; previous_state: string; new_state: string };
}

export async function assessObservationCoverage(
  subjectType: string,
  windowStart: string,
  windowEnd: string,
  subjectId?: string | null,
): Promise<CoverageAssessment> {
  const personId = encodeURIComponent(requirePersonId());
  const query = new URLSearchParams({
    subject_type: subjectType,
    window_start: windowStart,
    window_end: windowEnd,
  });
  if (subjectId) query.set("subject_id", subjectId);
  return await getJSON(`/change/coverage/${personId}?${query.toString()}`) as CoverageAssessment;
}

export async function recordObservationCoverage(input: {
  subject_type: string;
  subject_id?: string | null;
  supersedes_coverage_id?: string | null;
  window_start: string;
  window_end: string;
  coverage_status: CoverageStatus;
  source_evidence_ids?: string[];
  rationale: string;
}): Promise<ObservationCoverageRecord> {
  return await postJSON("/change/coverage", {
    person_id: requirePersonId(),
    source_evidence_ids: [],
    ...input,
  }) as ObservationCoverageRecord;
}

export type ChangeEvidence = {
  id: string;
  event_type: string;
  status: string;
  occurred_at: string;
  recorded_at: string | null;
  title: string;
  description: string | null;
  time_provenance: string | null;
  location_provenance: string | null;
};

export type ChangeAssertionEvidence = {
  id: string;
  subject_type: string;
  subject_id: string;
  field: string;
  assertion_kind: string;
  asserted_value: string;
  source_label: string;
  source_text: string | null;
  epistemic_state: string;
  assertion_status: string;
  observed_at: string | null;
  recorded_at: string;
  evidence_ids: string[];
};

export type ChangeObservationEvidence = {
  id: string;
  evidence_id: string;
  observation_kind: string;
  epistemic_status: string;
  subject_label: string;
  attribute: string;
  value_text: string | null;
  normalized_value: string | null;
  units: string | null;
  observed_at: string | null;
  occurred_at: string | null;
  source_passage: string;
  negated: boolean | null;
  hedge_marker: string | null;
  ambiguity_note: string | null;
};

export type SignificanceAssessmentReview = {
  id: string;
  assessment_id: string;
  person_id: string;
  actor_caregiver_id: string;
  action: "acknowledge" | "dispute" | "correct" | "follow_up";
  reason: string;
  corrected_interpretation: string | null;
  evidence_ids: string[];
  expected_previous_review_id: string | null;
  created_at: string;
};

export type SignificanceAssessmentReviewHistory = {
  assessment_id: string;
  person_id: string;
  assessment_active: boolean;
  review_status: string;
  review_history_truncated: boolean;
  reviews: SignificanceAssessmentReview[];
};

export async function getSignificanceAssessmentReviews(
  assessmentId: string,
  requestedPersonId?: string,
): Promise<SignificanceAssessmentReviewHistory> {
  requirePersonId(requestedPersonId);
  return await getJSON(
    `/change/significance-assessments/${encodeURIComponent(assessmentId)}/reviews`,
  ) as SignificanceAssessmentReviewHistory;
}

export async function createSignificanceAssessmentReview(
  assessmentId: string,
  input: {
    action: SignificanceAssessmentReview["action"];
    reason: string;
    corrected_interpretation?: string;
    evidence_ids?: string[];
    expected_previous_review_id: string | null;
  },
  requestedPersonId?: string,
): Promise<{ review: SignificanceAssessmentReview; idempotent_replay: boolean }> {
  requirePersonId(requestedPersonId);
  return await postJSON(
    `/change/significance-assessments/${encodeURIComponent(assessmentId)}/reviews`,
    input,
  ) as { review: SignificanceAssessmentReview; idempotent_replay: boolean };
}

export type ChangeDetail = {
  change: PersistedChange;
  evidence: ChangeEvidence[];
  assertions: ChangeAssertionEvidence[];
  observations: ChangeObservationEvidence[];
  significance_assessment?: { id: string; supporting_lcr_record_ids: string[]; review_status?: string } | null;
  confirmation_history: Array<{
    id: string;
    previous_status: string;
    new_status: string;
    actor_caregiver_id: string;
    reason: string | null;
    evidence_ids: string[];
    created_at: string;
  }>;
};

export async function getPersistedChangeDetail(changeId: string, requestedPersonId?: string): Promise<ChangeDetail> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await getJSON(`/change/changes/${personId}/${encodeURIComponent(changeId)}`) as ChangeDetail;
}

/** Recompute persisted change/pattern assessments from the care record's actual stored events. */
export async function reassessPersistedChangeIntelligence(requestedPersonId?: string): Promise<PersistedChange[]> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await postJSON(`/change/changes/reassess?person_id=${personId}`, {}) as PersistedChange[];
}

export type ChangeConfirmationStatus = "awaiting_confirmation" | "confirmed" | "rejected" | "inconclusive" | "resolved";

export async function transitionChangeConfirmation(
  changeId: string,
  status: ChangeConfirmationStatus,
  reason?: string,
  evidence_ids: string[] = [],
  requestedPersonId?: string,
): Promise<{ change: PersistedChange; transition_id: string; previous_status: string; new_status: string }> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await postJSON(
    `/change/changes/${personId}/${encodeURIComponent(changeId)}/confirmation`,
    { status, reason: reason?.trim() || null, evidence_ids },
  ) as { change: PersistedChange; transition_id: string; previous_status: string; new_status: string };
}


export type PatternDetail = {
  pattern: PersistedPattern;
  events: Array<{
    id: string;
    event_type: string;
    status: string;
    occurred_at: string;
    recorded_at: string | null;
    title: string;
    description: string | null;
    evidence_ids: string[];
    time_provenance: string | null;
  }>;
  changes: Array<{
    id: string;
    change_type: string;
    change_direction: string;
    previous_state: string | null;
    current_state: string | null;
    explanation: string | null;
    evidence_ids: string[];
    confirmation_status: string;
  }>;
};

export async function getPersistedPatternDetail(patternId: string, requestedPersonId?: string): Promise<PatternDetail> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await getJSON(
    `/change/patterns/${personId}/${encodeURIComponent(patternId)}`,
  ) as PatternDetail;
}


export type BehaviouralIntelligence = {
  schema_version: string;
  person_id: string;
  as_of: string;
  status: string;
  baseline: { status: string; observation_coverage: string; reason: string };
  behavioural_findings: Array<{
    category: string;
    observation_count: number;
    distinct_source_count?: number;
    distinct_reporter_count?: number;
    corroboration_status?: string;
    distinct_observation_days: number;
    first_observed_at: string;
    last_observed_at: string;
    pattern_status: string;
    personal_history_reference?: {
      status: "descriptive_only" | string;
      observation_count: number;
      distinct_observation_days: number;
      observed_span_days: number;
      observation_coverage: string;
      stable_personal_baseline_established: boolean;
      interpretation: string;
    };
    interpretation: string;
    evidence_ids: string[];
    source_record_ids?: string[];
    source_references: Array<{ observer_label?: string | null; observer_caregiver_id?: string | null; occurred_at?: string | null; epistemic_status?: string | null; source_record_id?: string | null; source_record_type?: string | null }>;
    recorded_frequency_context?: { current_14_day_observation_count?: number; previous_14_day_observation_count?: number; interpretation?: string };
    limitations?: string[];
  }>;
  suspected_context_associations: Array<{
    behaviour_category: string;
    context_dimension: string;
    context_value: string;
    association_status: string;
    observation_count: number;
    distinct_source_count?: number;
    distinct_reporter_count?: number;
    corroboration_status?: string;
    distinct_observation_days: number;
    statement: string;
    evidence_ids: string[];
    source_record_ids?: string[];
    alternative_explanations: string[];
  }>;
  intervention_response_history: Array<{
    behaviour_category: string;
    intervention: string;
    recorded_response: string;
    observation_count: number;
    distinct_source_count?: number;
    distinct_reporter_count?: number;
    corroboration_status?: string;
    evidence_ids: string[];
    source_record_ids?: string[];
    interpretation: string;
  }>;
  possible_physical_or_medical_contributors: Array<{
    behaviour_category: string;
    possible_contributors: string[];
    temporally_associated_observations?: Array<{
      possible_contributor: string;
      source_attribute: string;
      evidence_id: string;
      source_record_id?: string;
      occurred_at: string;
      time_difference_hours: number;
      relationship_status: "same_source_co_report" | "temporal_association_only";
    }>;
    sudden_change_language_present: boolean;
    evidence_ids: string[];
    source_record_ids?: string[];
    interpretation: string;
    guidance: string;
  }>;
  coverage_and_uncertainty: {
    source_observation_count: number;
    eligible_behaviour_observation_count: number;
    source_scan_truncated: boolean;
    observation_coverage: string;
    missing_data_is_not_absence: boolean;
    causal_claims_permitted: boolean;
    excluded_observations?: {
      missing_event_time?: number;
      uncertain_or_inferred?: number;
      negated_or_ambiguous?: number;
      missing_source?: number;
    };
    limitations: string[];
  };
  cide_assessment?: {
    policy_version: string;
    status: string;
    decision_authority: string;
    automatic_actions_taken: string[];
    care_record_writes: number;
    baseline_status: string;
    source_scan_truncated: boolean;
    decision_candidates: Array<{
      candidate_id: string;
      candidate_type: string;
      priority: string;
      status: string;
      title: string;
      reason: string;
      evidence_ids: string[];
      source_record_ids?: string[];
      required_human_action: string;
      prohibited_inference: string;
    }>;
    limitations: string[];
  };
};

export async function getBehaviouralIntelligence(requestedPersonId?: string): Promise<BehaviouralIntelligence> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await getJSON(`/change/behavioral-intelligence/${personId}`) as BehaviouralIntelligence;
}


export type CideDecisionClassification =
  | "immediate_safety_concern"
  | "prompt_professional_attention"
  | "emerging_pattern"
  | "clarification_required"
  | "continue_monitoring"
  | "positive_change"
  | "conflicting_evidence";

export type CideDecisionOutcome = {
  id: string;
  decision_id: string;
  outcome_status: string;
  observed_at: string | null;
  description: string | null;
  evidence_ids: string[];
  source_event_ids: string[];
  cide_event_type: string | null;
  created_at: string;
};

export type CideDecision = {
  id: string;
  person_id: string;
  title: string;
  decision_text: string;
  classification: CideDecisionClassification;
  urgency: "immediate" | "prompt" | "routine" | "unknown" | string;
  severity: string | null;
  confidence: number | null;
  recommended_action: string | null;
  escalation_reason: string | null;
  known_information: string[];
  missing_information: string[];
  conflicting_information: string[];
  evidence_ids: string[];
  source_snapshot: Record<string, unknown>;
  created_at: string;
  supersedes_decision_id: string | null;
  outcomes: CideDecisionOutcome[];
  lifecycle?: {
    status: "open" | "partially_resolved" | "resolved" | "reopened" | string;
    history: Array<{
      from: string;
      to: string;
      event_type: string;
      outcome_status: string | null;
      description: string;
      observed_at: string | null;
      recorded_at: string | null;
      evidence_count: number;
      source_event_count: number;
    }>;
    last_updated_at: string | null;
    is_caregiver_recorded: boolean;
    clinical_resolution_established: false;
  };
};

export type CideOutcomeInput = {
  idempotency_key: string;
  event_type: "caregiver_response" | "action_planned" | "action_taken" | "professional_contacted" | "outcome_observed" | "decision_corrected" | "safety_status_checked" | "decision_partially_resolved" | "decision_resolved" | "decision_reopened";
  outcome_status: "acknowledged" | "planned" | "completed" | "not_followed" | "unable_to_act" | "improved" | "worsened" | "unchanged" | "unknown" | "corrected" | "happening_now" | "not_happening_now" | "emergency_services_contacted" | "partially_resolved" | "resolved" | "reopened";
  description?: string;
  evidence_ids?: string[];
  source_event_ids?: string[];
  observed_at?: string;
};

export async function listCideDecisions(requestedPersonId?: string): Promise<CideDecision[]> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  const result = await getJSON(`/change/cide/${personId}/decisions?limit=100`) as { decisions?: CideDecision[] };
  return Array.isArray(result.decisions) ? result.decisions : [];
}

export type CideEvaluationResult = {
  status: "complete" | "partial" | string;
  emergency_screen_status?: "complete" | "incomplete" | string;
  source_scan_truncated: boolean;
  interpretation?: string;
  source_scan_counts?: Record<string, number>;
  limitations?: string[];
  candidate_count?: number;
  created_count?: number;
  existing_count?: number;
};

export async function evaluateCideDecisions(requestedPersonId?: string): Promise<CideEvaluationResult> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await postJSON(`/change/cide/${personId}/evaluate`, {}) as CideEvaluationResult;
}

export async function recordCideDecisionOutcome(
  decisionId: string,
  input: CideOutcomeInput,
  requestedPersonId?: string,
): Promise<CideDecisionOutcome> {
  const personId = encodeURIComponent(requirePersonId(requestedPersonId));
  return await postJSON(
    `/change/cide/${personId}/decisions/${encodeURIComponent(decisionId)}/outcomes`,
    input,
  ) as CideDecisionOutcome;
}
