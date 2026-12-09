import { getJSON, postJSON, putJSON } from "@/api/client";
import type { AdaptationPreferences } from "./index";

export type PersistedAdaptationProfile = {
  version: number;
  care_profile_version: number;
  revision_version: number;
  preferences: AdaptationPreferences;
  capacity_state: Record<string, unknown>;
  adaptation_state: Record<string, unknown>;
  updated_at: string | null;
};

export type AdaptationEventInput = {
  event_type: "capacity_check_in" | "burden_source_reported" | "support_changed" |
    "responsibility_changed" | "adaptation_feedback" | "recovery_reported" | "profile_corrected" | "capacity_check_in_dismissed";
  source?: "caregiver_report";
  event_data: Record<string, unknown>;
  occurred_at?: string;
};

export async function loadAdaptationProfile(): Promise<PersistedAdaptationProfile> {
  return await getJSON("/caregiver/adaptation") as PersistedAdaptationProfile;
}

export type AdaptationBurdenReport = {
  source: "night_supervision" | "medication" | "appointments" | "administration" |
    "family_coordination" | "employment" | "physical_care" | "emotional_strain" | "other";
  intensity: "low" | "moderate" | "high";
};

export async function saveAdaptationProfile(
  profile: Omit<PersistedAdaptationProfile, "updated_at" | "adaptation_state"> & {
    burden_report?: AdaptationBurdenReport;
  },
): Promise<PersistedAdaptationProfile> {
  return await putJSON("/caregiver/adaptation", {
    expected_version: profile.version,
    preferences: profile.preferences,
    capacity_state: profile.capacity_state,
    ...(profile.burden_report ? { burden_report: profile.burden_report } : {}),
  }) as PersistedAdaptationProfile;
}

export async function recordAdaptationEvent(event: AdaptationEventInput): Promise<{ id: string; event_type: string; recorded_at: string }> {
  return await postJSON("/caregiver/adaptation/events", event) as {
    id: string; event_type: string; recorded_at: string;
  };
}

export type FamilyCapacitySummary = {
  caregiver_count: number;
  availability: {
    available: number;
    limited: number;
    unavailable: number;
    unknown: number;
  };
  willingness: {
    willing: number;
    not_willing: number;
    unknown: number;
  };
  responsibilities: {
    explicitly_accepted: number;
    pending_confirmation: number;
    unassigned: number;
    identified_gaps: number;
    rejected: number;
    ambiguous_or_conflicting: number;
    by_type: Record<string, number>;
  };
  interpretation: string;
};

export type FamilyAvailabilityReport = {
  caregiver_id: string;
  is_mine: boolean;
  caregiver_label: string;
  availability_status: "available" | "limited" | "unavailable" | "unknown";
  willingness_status: "willing" | "not_willing" | "unknown";
  support_scope: "general" | "daily_care" | "medication" | "appointments" | "documents" | "supervision" | "transport" | "other";
  report_status: "confirmed" | "withdrawn" | "expired";
  confirmed_at: string;
  expires_at: string;
  is_current: boolean;
};

export async function loadFamilyAvailabilityReports(): Promise<FamilyAvailabilityReport[]> {
  const response = await getJSON("/caregiver/adaptation/family-availability") as { items?: FamilyAvailabilityReport[] };
  return Array.isArray(response.items) ? response.items : [];
}

export async function confirmFamilyAvailability(input: {
  availability_status: "available" | "limited" | "unavailable";
  willingness_status: "willing" | "not_willing";
  support_scope: FamilyAvailabilityReport["support_scope"];
  expires_at: string;
}): Promise<{ id: string }> {
  return await postJSON("/caregiver/adaptation/family-availability", input) as { id: string };
}

export async function withdrawFamilyAvailability(): Promise<{ id: string }> {
  return await postJSON("/caregiver/adaptation/family-availability/withdraw", {}) as { id: string };
}

export async function loadFamilyCapacitySummary(): Promise<FamilyCapacitySummary> {
  return await getJSON("/caregiver/adaptation/family-capacity") as FamilyCapacitySummary;
}

export type PersistedAdaptationEvent = {
  id: string;
  event_type: string;
  source: "caregiver_report";
  event_data: Record<string, unknown>;
  occurred_at: string;
  recorded_at: string;
};

export async function loadAdaptationEvents(
  eventType: string = "capacity_check_in",
): Promise<PersistedAdaptationEvent[]> {
  const supportedTypes = new Set([
    "capacity_check_in", "burden_source_reported", "support_changed",
    "responsibility_changed", "adaptation_feedback", "recovery_reported",
    "profile_corrected", "capacity_check_in_dismissed",
  ]);
  const selectedType = supportedTypes.has(eventType) ? eventType : "capacity_check_in";
  const response = await getJSON(
    `/caregiver/adaptation/events?limit=250&event_type=${encodeURIComponent(selectedType)}`,
  ) as {
    items?: PersistedAdaptationEvent[];
  };
  return Array.isArray(response.items) ? response.items : [];
}

export type WorkflowDurationBaselineInput = {
  workflow: "daily_care" | "documents" | "companion" | "lcr" | "appointments" | "handoffs" | "onboarding" | "settings";
  task_key: string;
  baseline_seconds: number;
  baseline_method: "caregiver_estimate" | "timed_observation";
  sample_count: number;
};

export async function recordWorkflowDurationBaseline(
  input: WorkflowDurationBaselineInput,
): Promise<{ id: string }> {
  return await postJSON("/caregiver/adaptation/duration-baselines", input) as { id: string };
}

export type AdaptationOutcomeSummary = {
  window_days: 30;
  workflow_activity: Record<string, Record<string, number>>;
  workflow_activity_consent: "active" | "not_enabled";
  time_saved_measurement: "not_available" | "matched_task_duration_comparisons_only";
  duration_comparisons: Array<{
    workflow: string;
    task_key: string;
    adaptation_version: number;
    baseline_seconds: number;
    baseline_method: "caregiver_estimate" | "timed_observation";
    baseline_sample_count: number;
    observed_median_seconds: number;
    observed_sample_count: number;
    difference_seconds: number;
    interpretation: "descriptive_comparison_not_causal_time_saved";
  }>;
  effort_observations_90d: number;
  effort_change_distribution_90d: Record<string, number>;
  effort_change_by_adaptation_version_90d: Record<string, Record<string, number>>;
  effort_observations: Array<{ workflow: string | null; effort_change: string; reported_at: string; adaptation_version: number | null }>;
  effort_observations_truncated: boolean;
  caregiver_reported_feedback_count: number;
  caregiver_reported_helpful: number;
  caregiver_reported_not_helpful: number;
  latest_feedback_at: string | null;
  capacity_check_ins: number;
  burden_reports: number;
  recovery_reports: number;
  interpretation: string;
};

export async function loadAdaptationOutcomeSummary(): Promise<AdaptationOutcomeSummary> {
  return await getJSON("/caregiver/adaptation/outcomes") as AdaptationOutcomeSummary;
}

export type PersistedAdaptationRevision = {
  version: number;
  snapshot: {
    preferences: AdaptationPreferences;
    capacity_state: Record<string, unknown>;
  };
  change_source: "explicit_preference" | "care_profile_update" | "restore";
  created_at: string;
};

export async function loadAdaptationRevisions(): Promise<PersistedAdaptationRevision[]> {
  const response = await getJSON("/caregiver/adaptation/revisions?limit=10") as {
    items?: PersistedAdaptationRevision[];
  };
  return Array.isArray(response.items) ? response.items : [];
}

export async function restoreAdaptationRevision(
  version: number,
  expectedVersion: number,
): Promise<PersistedAdaptationProfile> {
  return await postJSON(
    `/caregiver/adaptation/revisions/${version}/restore`,
    { expected_version: expectedVersion },
  ) as PersistedAdaptationProfile;
}

export type PersistedCareProfileState = {
  version: number;
  care_profile_state: import("@/lib/care-profile").CareProfileState | null;
};

export async function loadPersistedCareProfileState(): Promise<PersistedCareProfileState> {
  return await getJSON("/caregiver/adaptation/care-profile") as PersistedCareProfileState;
}

export async function savePersistedCareProfileState(
  expectedVersion: number,
  careProfileState: import("@/lib/care-profile").CareProfileState,
): Promise<PersistedCareProfileState> {
  return await putJSON("/caregiver/adaptation/care-profile", {
    expected_version: expectedVersion,
    care_profile_state: careProfileState,
  }) as PersistedCareProfileState;
}


export type CaregiverCapacityAssessment = {
  contract_version: string;
  assessment_type: "caregiver_capacity_support";
  state: "insufficient_information" | "no_current_pressure_reported" | "support_or_information_need_reported" | "emerging_pressure" | "increasing_strain" | "sustainability_concern";
  state_is_diagnostic: false;
  thresholds_validated: false;
  pressure_dimensions: string[];
  persistent_pressure_dimensions: string[];
  severe_pressure_dimensions: string[];
  reason_codes: string[];
  dimensions: Record<string, {
    status: "reported" | "not_reported";
    latest_value: string | null;
    occurred_at: string | null;
    recorded_at: string | null;
    report_count: number;
    pressure_reported: boolean;
    persistent_pressure_reported: boolean;
  }>;
  evidence: {
    examined_events: number;
    stale_events_excluded: number;
    non_caregiver_or_invalid_events_excluded: number;
    unresolved_correction_sources: number;
    sample_truncated: boolean;
    partial: boolean;
  };
  limitations: string[];
  suggested_next_step: string | null;
  care_demand_reconciliation?: {
    state: string;
    potential_mismatch: boolean;
    unresolved_coverage_signal: boolean;
    accepted_incoming_handoffs_count_as_demand: number;
    accepted_appointment_coverage_count_as_demand: number;
    pending_appointment_coverage: number;
    declined_appointment_coverage: number;
    withdrawn_appointment_coverage: number;
    appointments_with_unknown_time: number;
    capacity_state: string;
    explicitly_accepted_responsibilities: number;
    unconfirmed_or_inferred_responsibilities: number;
    responsibility_gaps_or_rejections: number;
    assigned_unresolved_open_loops: number;
    high_or_urgent_open_loops: number;
    past_deadline_open_loops: number;
    handoffs_in_scope: number;
    accepted_or_executed_handoffs: number;
    accepted_outgoing_handoffs: number;
    accepted_incoming_handoffs: number;
    pending_handoffs: number;
    pending_outgoing_handoffs: number;
    pending_incoming_handoffs: number;
    rejected_or_failed_handoffs: number;
    completed_handoffs: number;
    open_or_partially_covered_responsibility_gaps: number;
    handoff_history_truncated: boolean;
    responsibility_gap_history_truncated: boolean;
    responsibility_history_truncated: boolean;
    open_loop_history_truncated: boolean;
    partial: boolean;
    scope: "caregiver_scoped_reports_plus_person_level_coordination";
    limitations: string[];
  };
  care_coordination?: {
    responsibilities: {
      explicitly_accepted: number;
      pending_confirmation: number;
      unassigned: number;
      identified_gaps: number;
      rejected: number;
      ambiguous_or_conflicting: number;
      by_type: Record<string, number>;
    };
    authenticated_caregiver_responsibilities?: {
      in_scope: number;
      explicitly_accepted: number;
      unconfirmed: number;
      inferred_not_accepted: number;
      unknown_acceptance: number;
      joint_assignments: number;
      history_truncated: boolean;
      estimate_history_truncated?: boolean;
      estimated_responsibilities?: number;
      task_time_estimated_responsibilities?: number;
      supervision_estimated_responsibilities?: number;
      unquantified_responsibilities?: number;
      task_time_unquantified_responsibilities?: number;
      supervision_unquantified_responsibilities?: number;
      known_task_weekly_minutes?: number | null;
      known_supervision_hours_weekly?: number | null;
      stale_time_estimates?: number;
      time_demand: "not_quantified" | "caregiver_reported_partial_estimate";
      time_demand_reason: string;
    };
    availability: { available: number; limited: number; unavailable: number; unknown: number };
    willingness: { willing: number; not_willing: number; unknown: number };
    handoffs?: {
      in_scope: number;
      accepted_outgoing: number;
      accepted_incoming: number;
      pending_outgoing: number;
      pending_incoming: number;
      rejected_or_failed: number;
      history_truncated: boolean;
    };
    open_or_partially_covered_responsibility_gaps?: number;
    appointment_coverage?: {
      in_scope: number;
      accepted: number;
      pending: number;
      declined: number;
      completed: number;
      withdrawn: number;
      appointments_with_unknown_time: number;
      history_truncated: boolean;
      interpretation: string;
    };
    responsibility_data_truncated: boolean;
    availability_data_truncated: boolean;
    interpretation: string;
  };
};

export async function loadCaregiverCapacityAssessment(): Promise<CaregiverCapacityAssessment> {
  return await getJSON("/caregiver/adaptation/capacity-intelligence") as CaregiverCapacityAssessment;
}

export type ResponsibilityTimeEstimateItem = {
  responsibility_id: string;
  responsibility_type: string;
  scope: string | null;
  acceptance_status: string;
  is_joint: boolean;
  joint_allocation: "not_applicable" | "not_reported" | "reported" | "stale";
  schedule_pattern: string | null;
  estimate_status: "reported" | "stale" | "withdrawn" | "not_reported";
  estimate: null | {
    id: string;
    estimated_minutes_per_occurrence: number | null;
    estimated_occurrences_per_week: number | null;
    estimated_weekly_minutes: number | null;
    allocation_percent: number | null;
    allocated_weekly_minutes: number | null;
    supervision_hours_per_week: number | null;
    timezone: string;
    effective_from: string;
    recorded_at: string | null;
    provenance: string;
  };
};

export type ResponsibilityTimeEstimateList = {
  items: ResponsibilityTimeEstimateItem[];
  partial: boolean;
  as_of: string;
  interpretation: string;
};

export async function loadResponsibilityTimeEstimates(): Promise<ResponsibilityTimeEstimateList> {
  return await getJSON("/caregiver/adaptation/responsibility-time-estimates") as ResponsibilityTimeEstimateList;
}

export async function saveResponsibilityTimeEstimate(
  responsibilityId: string,
  input: {
    estimated_minutes_per_occurrence: number | null;
    estimated_occurrences_per_week: number | null;
    allocation_percent: number | null;
    supervision_hours_per_week: number | null;
    timezone: string;
  },
): Promise<{ id: string }> {
  return await postJSON(
    `/caregiver/adaptation/responsibilities/${encodeURIComponent(responsibilityId)}/time-estimates`,
    input,
  ) as { id: string };
}

export async function withdrawResponsibilityTimeEstimate(responsibilityId: string): Promise<void> {
  await postJSON(
    `/caregiver/adaptation/responsibilities/${encodeURIComponent(responsibilityId)}/time-estimates/withdraw`,
    {},
  );
}

export type AppointmentCoverageCoordination = {
  items: Array<{
    appointment_id: string;
    title: string;
    scheduled_at: string | null;
    scheduled_at_timezone: string | null;
    status: string;
    date_unknown: boolean;
    coverage_status: "no_explicit_coverage_record" | "awaiting_confirmation" | "some_coverage_accepted" | "some_coverage_completed" | "coverage_declined" | "coverage_withdrawn" | "coverage_status_unknown";
    coverage_records: Array<{
      coverage_event_id: string;
      caregiver_profile_id: string | null;
      caregiver_label: string;
      is_mine: boolean;
      coverage_role: "attend" | "transport" | "preparation" | "follow_up" | "supervision";
      status: "proposed" | "accepted" | "declined" | "withdrawn" | "completed";
      effective_from: string;
      timezone: string;
      recorded_at: string | null;
    }>;
  }>;
  caregiver_options: Array<{
    caregiver_profile_id: string;
    label: string;
    relationship: string;
    is_me: boolean;
  }>;
  current_caregiver_profile_id: string | null;
  person_id: string;
  can_manage_responsibilities: boolean;
  can_manage_handoffs: boolean;
  respite_requests: Array<{
    id: string;
    direction: "incoming" | "outgoing";
    from_label: string;
    to_label: string;
    support_scope: string;
    planned_duration_hours: number;
    effective_time: string | null;
    status: string;
    is_completed: boolean;
    is_expired: boolean;
    can_respond: boolean;
    can_complete: boolean;
  }>;
  partial: boolean;
  as_of: string;
  window_days: number;
  interpretation: string;
};

export async function loadAppointmentCoverageCoordination(): Promise<AppointmentCoverageCoordination> {
  return await getJSON("/caregiver/adaptation/appointment-coverage/coordination") as AppointmentCoverageCoordination;
}

export async function proposeAppointmentCoverage(
  appointmentId: string,
  caregiverProfileId: string,
  coverageRole: "attend" | "transport" | "preparation" | "follow_up" | "supervision",
  timezone: string,
): Promise<void> {
  await postJSON(
    `/caregiver/adaptation/appointments/${encodeURIComponent(appointmentId)}/coverage`,
    { caregiver_profile_id: caregiverProfileId, coverage_role: coverageRole, timezone },
  );
}

export async function respondToAppointmentCoverage(
  appointmentId: string,
  coverageEventId: string,
  decision: "accepted" | "declined",
  timezone: string,
): Promise<void> {
  await postJSON(
    `/caregiver/adaptation/appointments/${encodeURIComponent(appointmentId)}/coverage/${encodeURIComponent(coverageEventId)}/respond`,
    { decision, timezone },
  );
}

export async function withdrawAppointmentCoverage(
  appointmentId: string,
  coverageEventId: string,
): Promise<void> {
  await postJSON(
    `/caregiver/adaptation/appointments/${encodeURIComponent(appointmentId)}/coverage/${encodeURIComponent(coverageEventId)}/withdraw`,
    {},
  );
}

export async function completeAppointmentCoverage(
  appointmentId: string,
  coverageEventId: string,
): Promise<{ completion_evidence_status: string }> {
  return await postJSON(
    `/caregiver/adaptation/appointments/${encodeURIComponent(appointmentId)}/coverage/${encodeURIComponent(coverageEventId)}/complete`,
    {},
  ) as { completion_evidence_status: string };
}

export async function createRespiteRequest(input: {
  person_id: string;
  from_caregiver_id: string;
  to_caregiver_id: string;
  support_scope: "night_supervision" | "daily_care" | "personal_care" | "medication_support" | "transport" | "appointment_support" | "other";
  planned_duration_hours: number;
  effective_time: string;
}): Promise<{ id: string }> {
  return await postJSON("/caregiver-handoffs", {
    ...input,
    responsibility_type: "respite_support",
    handoff_kind: "respite",
    scope: input.support_scope,
    provenance: "caregiver_capacity_respite_request",
  }) as { id: string };
}

export async function acceptRespiteRequest(handoffId: string): Promise<void> {
  await postJSON(`/caregiver-handoffs/${encodeURIComponent(handoffId)}/accept`, {});
}

export async function declineRespiteRequest(handoffId: string): Promise<void> {
  await postJSON(
    `/caregiver-handoffs/${encodeURIComponent(handoffId)}/reject`,
    { reason: "I am unavailable for this respite period." },
  );
}

export async function completeRespiteRequest(handoffId: string): Promise<void> {
  await postJSON(
    `/caregiver-handoffs/${encodeURIComponent(handoffId)}/complete`,
    { completion_evidence: "The assigned caregiver reports that the planned respite support was provided. This is not independently verified." },
  );
}
