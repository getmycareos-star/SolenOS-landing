"use client";

import { useCallback, useEffect, useState } from "react";
import { HeartHandshake } from "lucide-react";
import { ensureAnonymousSession } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import {
  loadAdaptationProfile,
  saveAdaptationProfile,
  recordAdaptationEvent,
  loadFamilyCapacitySummary,
  loadFamilyAvailabilityReports,
  confirmFamilyAvailability,
  withdrawFamilyAvailability,
  recordWorkflowDurationBaseline,
  loadAdaptationOutcomeSummary,
  loadCaregiverCapacityAssessment,
  loadAdaptationEvents,
  type AdaptationOutcomeSummary,
  type CaregiverCapacityAssessment,
  type PersistedAdaptationEvent,
  loadAdaptationRevisions,
  restoreAdaptationRevision,
  type AdaptationBurdenReport,
  type PersistedAdaptationRevision,
  type PersistedAdaptationProfile,
  type FamilyCapacitySummary,
  type FamilyAvailabilityReport,
  type ResponsibilityTimeEstimateList,
  type AppointmentCoverageCoordination,
  loadAppointmentCoverageCoordination,
  proposeAppointmentCoverage,
  respondToAppointmentCoverage,
  withdrawAppointmentCoverage,
  completeAppointmentCoverage,
  createRespiteRequest,
  acceptRespiteRequest,
  declineRespiteRequest,
  completeRespiteRequest,
  loadResponsibilityTimeEstimates,
  saveResponsibilityTimeEstimate,
  withdrawResponsibilityTimeEstimate,
} from "@/lib/adaptation-engine/persistence";

function respiteRequestStatusLabel(request: AppointmentCoverageCoordination["respite_requests"][number]): string {
  if (request.is_completed) return "Completed (caregiver-reported)";
  if (request.is_expired) return "Past planned time — no completion report";
  switch (request.status) {
    case "unconfirmed": return "Waiting for response";
    case "accepted": return "Accepted";
    case "rejected": return "Declined";
    case "executed": return "Marked complete";
    case "failed": return "Not completed";
    default: return "Status unavailable";
  }
}

function appointmentCoverageStatusLabel(status: AppointmentCoverageCoordination["items"][number]["coverage_status"]): string {
  switch (status) {
    case "no_explicit_coverage_record": return "No caregiver is listed yet";
    case "awaiting_confirmation": return "Waiting for a caregiver to respond";
    case "some_coverage_accepted": return "At least one caregiver has accepted a role";
    case "some_coverage_completed": return "A caregiver marked a role complete";
    case "coverage_declined": return "A caregiver declined a request";
    case "coverage_withdrawn": return "An assignment was withdrawn";
    default: return "Caregiver arrangements are not available";
  }
}

const DEFAULT_PROFILE: PersistedAdaptationProfile = {
  version: 0,
  care_profile_version: 0,
  revision_version: 0,
  preferences: {},
  capacity_state: {},
  adaptation_state: {},
  updated_at: null,
};


function resolveLatestActiveCapacityReport(events: PersistedAdaptationEvent[]): {
  report: PersistedAdaptationEvent | null;
  rootId: string | null;
} {
  const byId = new Map<string, PersistedAdaptationEvent>(events.map((item) => [item.id, item] as const));
  const withdrawnIds = new Set(events
    .filter((item) => item.event_type === "capacity_check_in" && item.event_data.report_action === "withdraw")
    .map((item) => String(item.event_data.target_event_id)));
  const activeCorrections = events.filter((item) =>
    item.event_type === "capacity_check_in" &&
    item.event_data.report_action === "correct" &&
    !withdrawnIds.has(item.id)
  );
  const supersededIds = new Set(activeCorrections.map((item) => String(item.event_data.target_event_id)));
  const candidates = events.filter((item) =>
    item.event_type === "capacity_check_in" &&
    item.event_data.report_action !== "withdraw" &&
    !withdrawnIds.has(item.id) &&
    !supersededIds.has(item.id)
  ).sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at));

  for (const report of candidates) {
    let current = report;
    let invalidChain = false;
    const seen = new Set<string>();
    while (typeof current.event_data.target_event_id === "string") {
      const parentId = current.event_data.target_event_id;
      if (seen.has(parentId)) { invalidChain = true; break; }
      if (withdrawnIds.has(parentId)) { invalidChain = true; break; }
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      current = parent;
    }
    if (invalidChain || withdrawnIds.has(current.id)) continue;
    return { report, rootId: current.id };
  }
  return { report: null, rootId: null };
}

const CAPACITY_DIMENSION_LABELS: Record<string, string> = {
  emotional_exhaustion: "Emotional exhaustion",
  stress_overwhelm: "Stress and overwhelm",
  sleep: "Sleep",
  available_time: "Time available for caregiving",
  support_available: "Help available from others",
  care_confidence: "Confidence in providing care",
  condition_understanding: "Understanding of the condition",
  responsibility_difficulty: "Managing responsibilities",
  respite_need: "Need for respite",
};

function formatCapacityDimensionValue(dimension: string, value: string): string {
  const labels: Record<string, string> = {
    none: dimension === "support_available" ? "No regular help" : "Not at all",
    mild: "A little",
    moderate: "Moderately",
    high: "A lot",
    severe: "Extremely",
    manageable: "Manageable",
    somewhat_overwhelmed: "A little overwhelming",
    overwhelmed: "Overwhelming",
    unable_to_manage: "Unable to manage",
    adequate: "Getting enough rest",
    disrupted: "Somewhat disrupted",
    severely_disrupted: "Very disrupted",
    available: "Enough room",
    some: "Some room",
    limited: "Limited",
    very_limited: "Very little room",
    reliable: "Reliable help",
    confident: "Confident",
    mostly_confident: "Mostly confident",
    uncertain: "Uncertain",
    low: "Not confident",
    understands: "Understands",
    some_questions: "Has some questions",
    needs_explanation: "Needs more explanation",
    difficult: "Difficult",
    very_difficult: "Very difficult",
    unmanageable: "Unable to manage",
    not_needed: "Not needed right now",
    would_help: "Would help",
    needed: "Needed",
    urgent: "Urgently needed",
  };
  return labels[value] ?? value;
}

export function CaregiverAdaptationCard() {
  const { show, render } = useToast();
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [capacity, setCapacity] = useState("unknown");
  const [sleep, setSleep] = useState("unknown");
  const [supportAvailable, setSupportAvailable] = useState("unknown");
  const [responseLength, setResponseLength] = useState<"short" | "standard" | "expanded">("standard");
  const [interactionDensity, setInteractionDensity] = useState<"reduced" | "standard" | "expanded">("standard");
  const [reminderTolerance, setReminderTolerance] = useState<"low" | "standard">("standard");
  const [checkInFrequency, setCheckInFrequency] = useState<"never" | "weekly" | "when_needed">("never");
  const [checkInSuppressedUntil, setCheckInSuppressedUntil] = useState<string | null>(null);
  const [burdenSource, setBurdenSource] = useState<AdaptationBurdenReport["source"] | "">("");
  const [burdenIntensity, setBurdenIntensity] = useState<"low" | "moderate" | "high">("moderate");
  const [family, setFamily] = useState<FamilyCapacitySummary | null>(null);
  const [familyAvailability, setFamilyAvailability] = useState<FamilyAvailabilityReport[]>([]);
  const [availabilityStatus, setAvailabilityStatus] = useState<"available" | "limited" | "unavailable" | "">("");
  const [willingnessStatus, setWillingnessStatus] = useState<"willing" | "not_willing" | "">("");
  const [availabilityScope, setAvailabilityScope] = useState<FamilyAvailabilityReport["support_scope"]>("general");
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [baselineMinutes, setBaselineMinutes] = useState("5");
  const [baselineSaving, setBaselineSaving] = useState(false);
  const [effortChange, setEffortChange] = useState<"much_less" | "a_little_less" | "about_the_same" | "a_little_more" | "much_more" | "not_sure">("not_sure");
  const [outcomes, setOutcomes] = useState<AdaptationOutcomeSummary | null>(null);
  const [revisions, setRevisions] = useState<PersistedAdaptationRevision[]>([]);
  const [feedback, setFeedback] = useState<"helpful" | "not_helpful" | "">("");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [capacityAssessment, setCapacityAssessment] = useState<CaregiverCapacityAssessment | null>(null);
  const [responsibilityEstimates, setResponsibilityEstimates] = useState<ResponsibilityTimeEstimateList | null>(null);
  const [selectedResponsibilityId, setSelectedResponsibilityId] = useState("");
  const [taskMinutes, setTaskMinutes] = useState("");
  const [taskOccurrences, setTaskOccurrences] = useState("");
  const [supervisionHours, setSupervisionHours] = useState("");
  const [allocationPercent, setAllocationPercent] = useState("");
  const [estimateSaving, setEstimateSaving] = useState(false);
  const [appointmentCoverage, setAppointmentCoverage] = useState<AppointmentCoverageCoordination | null>(null);
  const [appointmentAssignees, setAppointmentAssignees] = useState<Record<string, string>>({});
  const [appointmentCoverageRole, setAppointmentCoverageRole] = useState<"attend" | "transport" | "preparation" | "follow_up" | "supervision">("attend");
  const [appointmentCoverageSaving, setAppointmentCoverageSaving] = useState(false);
  const [respiteSupportScope, setRespiteSupportScope] = useState<"night_supervision" | "daily_care" | "personal_care" | "medication_support" | "transport" | "appointment_support" | "other">("night_supervision");
  const [respiteDurationHours, setRespiteDurationHours] = useState("4");
  const [respiteStartTime, setRespiteStartTime] = useState("");
  const [respiteSaving, setRespiteSaving] = useState(false);
  const [latestCapacityReport, setLatestCapacityReport] = useState<PersistedAdaptationEvent | null>(null);
  const [capacityReportRootId, setCapacityReportRootId] = useState<string | null>(null);
  const [wellbeing, setWellbeing] = useState({
    emotional_exhaustion: "unknown",
    stress_overwhelm: "unknown",
    care_confidence: "unknown",
    condition_understanding: "unknown",
    responsibility_difficulty: "unknown",
    respite_need: "unknown",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const latestReportAgeMs = latestCapacityReport
    ? Date.now() - Date.parse(latestCapacityReport.occurred_at)
    : Number.POSITIVE_INFINITY;
  const checkInDue = latestReportAgeMs >= 7 * 24 * 60 * 60 * 1000;
  const capacityPressureReported = Boolean(capacityAssessment && [
    "emerging_pressure", "increasing_strain", "sustainability_concern",
  ].includes(capacityAssessment.state));
  const checkInSuppressed = Boolean(checkInSuppressedUntil && Date.parse(checkInSuppressedUntil) > Date.now());
  const shouldOfferCheckIn = !checkInSuppressed && checkInDue && (
    checkInFrequency === "weekly" ||
    (checkInFrequency === "when_needed" && capacityPressureReported)
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const [saved, familySummary, history, availabilityReports, outcomeSummary, capacityAssessmentResult, adaptationEvents, timeEstimateResult, dismissalEvents, appointmentCoverageResult] = await Promise.all([
        loadAdaptationProfile(),
        loadFamilyCapacitySummary().catch(() => null),
        loadAdaptationRevisions().catch(() => []),
        loadFamilyAvailabilityReports().catch(() => []),
        loadAdaptationOutcomeSummary().catch(() => null),
        loadCaregiverCapacityAssessment().catch(() => null),
        loadAdaptationEvents().catch(() => []),
        loadResponsibilityTimeEstimates().catch(() => null),
        loadAdaptationEvents("capacity_check_in_dismissed").catch(() => []),
        loadAppointmentCoverageCoordination().catch(() => null),
      ]);
      setProfile(saved);
      const savedCapacity = saved.capacity_state.available_time;
      setCapacity(typeof savedCapacity === "string" ? savedCapacity : "unknown");
      setSleep(typeof saved.capacity_state.sleep === "string" ? saved.capacity_state.sleep : "unknown");
      setSupportAvailable(typeof saved.capacity_state.support_available === "string" ? saved.capacity_state.support_available : "unknown");
      setResponseLength(saved.preferences.response_length ?? "standard");
      setInteractionDensity(saved.preferences.interaction_density ?? "standard");
      setReminderTolerance(saved.preferences.reminder_tolerance ?? "standard");
      setCheckInFrequency(saved.preferences.preferred_check_in ?? "never");
      setFamily(familySummary);
      setFamilyAvailability(availabilityReports);
      setOutcomes(outcomeSummary);
      setCapacityAssessment(capacityAssessmentResult);
      setResponsibilityEstimates(timeEstimateResult);
      setAppointmentCoverage(appointmentCoverageResult);
      if (appointmentCoverageResult?.caregiver_options.length) {
        setAppointmentAssignees((current) => {
          const next = { ...current };
          for (const item of appointmentCoverageResult.items) {
            if (!next[item.appointment_id]) {
              next[item.appointment_id] = appointmentCoverageResult.caregiver_options.find((option) => !option.is_me)?.caregiver_profile_id
                ?? appointmentCoverageResult.caregiver_options[0].caregiver_profile_id;
            }
          }
          if (!next["__respite__"]) {
            next["__respite__"] = appointmentCoverageResult.caregiver_options.find((option) => !option.is_me && option.can_manage_handoffs)?.caregiver_profile_id ?? "";
          }
          return next;
        });
      }
      const latestDismissal = dismissalEvents
        .filter((item) => typeof item.event_data.cooldown_until === "string")
        .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))[0];
      setCheckInSuppressedUntil(
        latestDismissal && typeof latestDismissal.event_data.cooldown_until === "string"
          ? latestDismissal.event_data.cooldown_until : null,
      );
      if (timeEstimateResult?.items.length) {
        setSelectedResponsibilityId((current) =>
          current && timeEstimateResult.items.some((item) => item.responsibility_id === current)
            ? current : timeEstimateResult.items[0].responsibility_id,
        );
      }
      const activeCapacityReport = resolveLatestActiveCapacityReport(adaptationEvents);
      setLatestCapacityReport(activeCapacityReport.report);
      setCapacityReportRootId(activeCapacityReport.rootId);
      setRevisions(history);
    } catch {
      setError("We couldn't load your support preferences. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const restore = async (version: number) => {
    setSaving(true);
    setError("");
    try {
      const restored = await restoreAdaptationRevision(version, profile.version);
      setProfile(restored);
      const savedCapacity = restored.capacity_state.available_time;
      setCapacity(typeof savedCapacity === "string" ? savedCapacity : "unknown");
      setResponseLength(restored.preferences.response_length ?? "standard");
      setInteractionDensity(restored.preferences.interaction_density ?? "standard");
      setReminderTolerance(restored.preferences.reminder_tolerance ?? "standard");
      setCheckInFrequency(restored.preferences.preferred_check_in ?? "never");
      setRevisions(await loadAdaptationRevisions());
      show("Your earlier support preferences were restored.", "success");
    } catch {
      setError("We couldn't restore those preferences. Reload your settings and try again.");
      show("Your preferences weren't restored.", "error");
    } finally {
      setSaving(false);
    }
  };

  const refreshRespiteCoordination = async () => {
    setAppointmentCoverage(await loadAppointmentCoverageCoordination());
  };

  const submitRespiteRequest = async () => {
    if (!appointmentCoverage?.can_manage_handoffs) return;
    const target = appointmentAssignees["__respite__"];
    const duration = Number(respiteDurationHours);
    const effective = new Date(respiteStartTime);
    if (!target || appointmentCoverage.caregiver_options.find((option) => option.caregiver_profile_id === target)?.is_me) {
      show("Choose another authorized caregiver for respite support.", "error");
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 168) {
      show("Choose a duration between 1 and 168 hours.", "error");
      return;
    }
    if (!respiteStartTime || !Number.isFinite(effective.getTime()) || effective.getTime() < Date.now() - 5 * 60 * 1000) {
      show("Choose a valid start time that is not in the past.", "error");
      return;
    }
    setRespiteSaving(true);
    try {
      await createRespiteRequest({
        caregiver_profile_id: target,
        support_scope: respiteSupportScope,
        planned_duration_hours: duration,
        effective_time: effective.toISOString(),
      });
      await refreshRespiteCoordination();
      setRespiteStartTime("");
      show("Respite request sent. It is not planned coverage until the other caregiver accepts.", "success");
    } catch {
      show("The respite request could not be sent. Check the care-team access and start time.", "error");
    } finally {
      setRespiteSaving(false);
    }
  };

  const respondRespiteRequest = async (handoffId: string, action: "accept" | "decline") => {
    setRespiteSaving(true);
    try {
      if (action === "accept") await acceptRespiteRequest(handoffId);
      else await declineRespiteRequest(handoffId);
      await refreshRespiteCoordination();
      show(action === "accept" ? "You accepted the respite request." : "You declined the respite request.", "success");
    } catch {
      show("Your respite response could not be saved. The request may have changed.", "error");
    } finally {
      setRespiteSaving(false);
    }
  };

  const completeRespiteSupport = async (handoffId: string) => {
    setRespiteSaving(true);
    try {
      await completeRespiteRequest(handoffId);
      await refreshRespiteCoordination();
      show("The respite support was marked complete based on the assigned caregiver's report.", "success");
    } catch {
      show("The respite request could not be marked complete.", "error");
    } finally {
      setRespiteSaving(false);
    }
  };

  const refreshAppointmentCoverage = async () => {
    setAppointmentCoverage(await loadAppointmentCoverageCoordination());
  };

  const requestAppointmentCoverage = async (appointmentId: string) => {
    const caregiverProfileId = appointmentAssignees[appointmentId];
    if (!caregiverProfileId) return;
    setAppointmentCoverageSaving(true);
    try {
      await proposeAppointmentCoverage(
        appointmentId,
        caregiverProfileId,
        appointmentCoverageRole,
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      );
      await refreshAppointmentCoverage();
      show("Coverage request recorded. It is not confirmed until the assigned caregiver accepts.", "success");
    } catch {
      show("The coverage request could not be recorded. Check the latest appointment state.", "error");
    } finally {
      setAppointmentCoverageSaving(false);
    }
  };

  const respondAppointmentCoverage = async (
    appointmentId: string,
    coverageEventId: string,
    decision: "accepted" | "declined",
  ) => {
    setAppointmentCoverageSaving(true);
    try {
      await respondToAppointmentCoverage(
        appointmentId,
        coverageEventId,
        decision,
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      );
      await refreshAppointmentCoverage();
      show(decision === "accepted" ? "You accepted this coverage responsibility." : "You declined this coverage request.", "success");
    } catch {
      show("Your response could not be saved. The request may have changed.", "error");
    } finally {
      setAppointmentCoverageSaving(false);
    }
  };

  const completeAppointmentCoverageRecord = async (appointmentId: string, coverageEventId: string) => {
    setAppointmentCoverageSaving(true);
    try {
      const result = await completeAppointmentCoverage(appointmentId, coverageEventId);
      await refreshAppointmentCoverage();
      show(
        result.completion_evidence_status === "caregiver_reported_not_independently_verified"
          ? "Your part is marked complete. This is your report, not independent verification."
          : "Your appointment role was marked complete.",
        "success",
      );
    } catch {
      show("This role could not be marked complete. It may have changed since you opened it.", "error");
    } finally {
      setAppointmentCoverageSaving(false);
    }
  };

  const withdrawAppointmentCoverageRecord = async (appointmentId: string, coverageEventId: string) => {
    setAppointmentCoverageSaving(true);
    try {
      await withdrawAppointmentCoverage(appointmentId, coverageEventId);
      await refreshAppointmentCoverage();
      show("Your appointment coverage record was withdrawn.", "success");
    } catch {
      show("The coverage record could not be withdrawn.", "error");
    } finally {
      setAppointmentCoverageSaving(false);
    }
  };

  const dismissCapacityCheckIn = async () => {
    setFeedbackSaving(true);
    try {
      await recordAdaptationEvent({
        event_type: "capacity_check_in_dismissed",
        source: "caregiver_report",
        event_data: { cooldown_days: 7 },
      });
      const events = await loadAdaptationEvents("capacity_check_in_dismissed");
      const latest = events
        .filter((item) => typeof item.event_data.cooldown_until === "string")
        .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))[0];
      setCheckInSuppressedUntil(
        latest && typeof latest.event_data.cooldown_until === "string"
          ? latest.event_data.cooldown_until : null,
      );
      show("We'll give you some space before offering another check-in.", "success");
    } catch {
      show("We couldn't save that preference. You can still skip the check-in.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const saveResponsibilityEstimate = async () => {
    if (!selectedResponsibilityId) return;
    const minutes = taskMinutes.trim() === "" ? null : Number(taskMinutes);
    const occurrences = taskOccurrences.trim() === "" ? null : Number(taskOccurrences);
    const supervision = supervisionHours.trim() === "" ? null : Number(supervisionHours);
    const selectedItem = responsibilityEstimates?.items.find((item) => item.responsibility_id === selectedResponsibilityId);
    const allocation = allocationPercent.trim() === "" ? null : Number(allocationPercent);
    if (selectedItem?.is_joint && minutes !== null && allocation === null) {
      show("For a joint responsibility, enter the share of task time that you personally cover.", "error");
      return;
    }
    if (allocation !== null && (!Number.isFinite(allocation) || allocation < 0 || allocation > 100)) {
      show("Your share must be between 0 and 100 percent.", "error");
      return;
    }
    if ((minutes === null) !== (occurrences === null)) {
      show("Enter both task duration and weekly frequency, or leave both blank.", "error");
      return;
    }
    if (minutes === null && supervision === null) {
      show("Enter a task estimate or separate supervision hours.", "error");
      return;
    }
    if ((minutes !== null && (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440)) ||
        (occurrences !== null && (!Number.isFinite(occurrences) || occurrences < 0 || occurrences > 168)) ||
        (supervision !== null && (!Number.isFinite(supervision) || supervision < 0 || supervision > 168))) {
      show("Check the duration, weekly frequency and supervision values.", "error");
      return;
    }
    setEstimateSaving(true);
    try {
      await saveResponsibilityTimeEstimate(selectedResponsibilityId, {
        estimated_minutes_per_occurrence: minutes,
        estimated_occurrences_per_week: occurrences,
        allocation_percent: selectedItem?.is_joint && minutes !== null ? allocation : null,
        supervision_hours_per_week: supervision,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      setResponsibilityEstimates(await loadResponsibilityTimeEstimates());
      setTaskMinutes("");
      setTaskOccurrences("");
      setSupervisionHours("");
      setAllocationPercent("");
      const assessment = await loadCaregiverCapacityAssessment().catch(() => null);
      setCapacityAssessment(assessment);
      show("Your estimate was saved. It remains separate from measured task time.", "success");
    } catch {
      show("The estimate could not be saved. No previous report was changed.", "error");
    } finally {
      setEstimateSaving(false);
    }
  };

  const withdrawResponsibilityEstimate = async (responsibilityId: string) => {
    setEstimateSaving(true);
    try {
      await withdrawResponsibilityTimeEstimate(responsibilityId);
      setResponsibilityEstimates(await loadResponsibilityTimeEstimates());
      setCapacityAssessment(await loadCaregiverCapacityAssessment().catch(() => null));
      show("The estimate was withdrawn from the current workload summary.", "success");
    } catch {
      show("The estimate could not be withdrawn.", "error");
    } finally {
      setEstimateSaving(false);
    }
  };

  const saveAvailability = async () => {
    if (!availabilityStatus || !willingnessStatus) return;
    setAvailabilitySaving(true);
    try {
      await confirmFamilyAvailability({
        availability_status: availabilityStatus,
        willingness_status: willingnessStatus,
        support_scope: availabilityScope,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
      const [reports, summary] = await Promise.all([loadFamilyAvailabilityReports(), loadFamilyCapacitySummary()]);
      setFamilyAvailability(reports);
      setFamily(summary);
      show("Your availability was shared with the care team for 7 days.", "success");
    } catch {
      show("Your availability couldn't be saved. Try again.", "error");
    } finally {
      setAvailabilitySaving(false);
    }
  };

  const withdrawAvailability = async () => {
    setAvailabilitySaving(true);
    try {
      await withdrawFamilyAvailability();
      const [reports, summary] = await Promise.all([loadFamilyAvailabilityReports(), loadFamilyCapacitySummary()]);
      setFamilyAvailability(reports);
      setFamily(summary);
      show("Your availability confirmation was withdrawn.", "success");
    } catch {
      show("Your availability couldn't be withdrawn. Try again.", "error");
    } finally {
      setAvailabilitySaving(false);
    }
  };

  const saveDurationBaseline = async () => {
    setBaselineSaving(true);
    try {
      await recordWorkflowDurationBaseline({
        workflow: "daily_care",
        task_key: "record_daily_update",
        baseline_seconds: Number(baselineMinutes) * 60,
        baseline_method: "caregiver_estimate",
        sample_count: 1,
      });
      setOutcomes(await loadAdaptationOutcomeSummary().catch(() => outcomes));
      show("Your starting estimate was saved. SolenOS will compare it only after enough completed updates are measured.", "success");
    } catch {
      show("Your starting estimate couldn't be saved. Optional improvement consent may be required.", "error");
    } finally {
      setBaselineSaving(false);
    }
  };

  const sendFeedback = async (usefulness: "helpful" | "not_helpful") => {
    setFeedbackSaving(true);
    try {
      await recordAdaptationEvent({
        event_type: "adaptation_feedback",
        source: "caregiver_report",
        event_data: { usefulness },
      });
      setFeedback(usefulness);
      show("Thank you. Your feedback was saved.", "success");
    } catch {
      show("Your feedback couldn't be saved. You can try again later.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const saveEffortCheckIn = async () => {
    setFeedbackSaving(true);
    try {
      const usefulness = effortChange === "much_less" || effortChange === "a_little_less"
        ? "helpful"
        : effortChange === "not_sure" ? "uncertain" : "not_helpful";
      await recordAdaptationEvent({
        event_type: "adaptation_feedback",
        source: "caregiver_report",
        event_data: { usefulness, effort_change: effortChange, workflow: "daily_care", adaptation_version: profile.version },
      });
      setOutcomes(await loadAdaptationOutcomeSummary());
      show("Your effort check-in was saved.", "success");
    } catch {
      show("Your effort check-in couldn't be saved. Try again later.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const refreshCapacityAssessment = async (): Promise<boolean> => {
    const [assessmentResult, eventsResult] = await Promise.all([
      loadCaregiverCapacityAssessment().then((value) => ({ value, ok: true as const })).catch(() => ({ value: null, ok: false as const })),
      loadAdaptationEvents().then((value) => ({ value, ok: true as const })).catch(() => ({ value: [] as PersistedAdaptationEvent[], ok: false as const })),
    ]);
    setCapacityAssessment(assessmentResult.value);
    const activeCapacityReport = resolveLatestActiveCapacityReport(eventsResult.value);
    setLatestCapacityReport(activeCapacityReport.report);
    setCapacityReportRootId(activeCapacityReport.rootId);
    return assessmentResult.ok && eventsResult.ok;
  };

  const withdrawLatestCapacityReport = async () => {
    if (!latestCapacityReport || !capacityReportRootId) return;
    setFeedbackSaving(true);
    try {
      await recordAdaptationEvent({
        event_type: "capacity_check_in",
        source: "caregiver_report",
        event_data: {
          capacity: "unknown",
          report_action: "withdraw",
          target_event_id: capacityReportRootId,
        },
      });
      const refreshed = await refreshCapacityAssessment();
      show(
        refreshed
          ? "Your latest check-in was withdrawn from the current assessment."
          : "Your check-in was withdrawn. The current summary couldn't be refreshed yet.",
        "success",
      );
    } catch {
      show("Your check-in couldn't be withdrawn. No existing report was changed.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const correctLatestCapacityReport = async () => {
    if (!latestCapacityReport) return;
    const corrected = Object.fromEntries(
      Object.entries(wellbeing).filter(([, value]) => value !== "unknown"),
    );
    if (Object.keys(corrected).length === 0) {
      show("Choose at least one corrected answer.", "error");
      return;
    }
    setFeedbackSaving(true);
    try {
      await recordAdaptationEvent({
        event_type: "capacity_check_in",
        source: "caregiver_report",
        event_data: {
          capacity: "unknown",
          report_action: "correct",
          target_event_id: latestCapacityReport.id,
          ...corrected,
        },
      });
      const refreshed = await refreshCapacityAssessment();
      setWellbeing({
        emotional_exhaustion: "unknown",
        stress_overwhelm: "unknown",
        care_confidence: "unknown",
        condition_understanding: "unknown",
        responsibility_difficulty: "unknown",
        respite_need: "unknown",
      });
      show(
        refreshed
          ? "Your correction was saved. The earlier report remains in the history but is no longer used in the current assessment."
          : "Your correction was saved, but the current summary couldn't be refreshed yet.",
        "success",
      );
    } catch {
      show("Your correction couldn't be saved. The earlier report remains unchanged.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const saveWellbeingCheckIn = async () => {
    const reported = Object.fromEntries(
      Object.entries(wellbeing).filter(([, value]) => value !== "unknown"),
    );
    if (Object.keys(reported).length === 0) {
      show("Choose at least one answer, or leave this optional check-in unanswered.", "error");
      return;
    }
    setFeedbackSaving(true);
    try {
      const reportedCapacity = capacity === "some" || capacity === "available" ? "normal" : capacity;
      await recordAdaptationEvent({
        event_type: "capacity_check_in",
        source: "caregiver_report",
        event_data: {
          capacity: reportedCapacity,
          available_time: capacity,
          sleep,
          support_available: supportAvailable,
          ...reported,
        },
      });
      const refreshed = await refreshCapacityAssessment();
      setWellbeing({
        emotional_exhaustion: "unknown",
        stress_overwhelm: "unknown",
        care_confidence: "unknown",
        condition_understanding: "unknown",
        responsibility_difficulty: "unknown",
        respite_need: "unknown",
      });
      show(
        refreshed
          ? "Your optional check-in was saved. You can review or change what you share at any time."
          : "Your check-in was saved, but the current summary couldn't be refreshed yet.",
        "success",
      );
    } catch {
      show("Your check-in couldn't be saved. No answer was recorded.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const next = await saveAdaptationProfile({
        version: profile.version,
        care_profile_version: profile.care_profile_version,
        revision_version: profile.revision_version,
        preferences: {
          ...profile.preferences,
          response_length: responseLength,
          interaction_density: interactionDensity,
          reminder_tolerance: reminderTolerance,
          preferred_check_in: checkInFrequency,
        },
        capacity_state: { ...profile.capacity_state, available_time: capacity, sleep, support_available: supportAvailable, self_reported: true },
        ...(burdenSource ? { burden_report: { source: burdenSource, intensity: burdenIntensity } } : {}),
      });
      setProfile(next);
      setRevisions(await loadAdaptationRevisions().catch(() => revisions));
      // Preferences, capacity check-ins, and an optional burden report are
      // committed together by the backend or not at all.
      setBurdenSource("");
      show("Your support preferences were saved.", "success");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(message.includes("changed") || message.includes("409")
        ? "Your preferences changed in another session. Reload them before saving again."
        : "Your preferences weren't saved. Check your connection and try again.");
      show("Your preferences weren't saved.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mobile-settings-card" aria-labelledby="caregiver-adaptation-title">
      <h2 id="caregiver-adaptation-title" className="mobile-settings-card-title">
        <HeartHandshake size={16} aria-hidden /> Make SolenOS easier to use
      </h2>
      <p className="mobile-settings-hint">
        These optional choices help SolenOS adjust how it supports you. They do not change the care record or decide what is medically important.
      </p>
      {loading && <p className="mobile-settings-hint" role="status">Loading your support preferences…</p>}
      {error && <div className="mobile-settings-hint" role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()} disabled={loading || saving}>Try again</Button></div>}
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much room do you have for caregiving right now?</span>
        <select className="mobile-settings-input" value={capacity} disabled={loading || saving} onChange={(event) => setCapacity(event.target.value)}>
          <option value="unknown">I'd rather not say</option>
          <option value="very_limited">Very little room right now</option>
          <option value="limited">Some room, but I'm stretched</option>
          <option value="some">I can manage most things</option>
          <option value="available">I have enough support and time</option>
        </select>
        <span className="mobile-settings-hint">This is your own report, not a score or a diagnosis. You can change it whenever things change.</span>
      </label>
      <details className="mobile-settings-row">
        <summary className="mobile-settings-label">Share a little more about your situation (optional)</summary>
        <div style={{ display: "grid", gap: "0.75rem", width: "100%", marginTop: "0.5rem" }}>
          <label className="mobile-settings-label">How has your sleep been?
            <select className="mobile-settings-input" value={sleep} disabled={loading || saving} onChange={(event) => setSleep(event.target.value)}>
              <option value="unknown">I'd rather not say</option>
              <option value="severely_disrupted">Very disrupted</option>
              <option value="disrupted">Somewhat disrupted</option>
              <option value="adequate">Getting enough rest</option>
            </select>
          </label>
          <label className="mobile-settings-label">How much help is available from other people?
            <select className="mobile-settings-input" value={supportAvailable} disabled={loading || saving} onChange={(event) => setSupportAvailable(event.target.value)}>
              <option value="unknown">I'm not sure / I'd rather not say</option>
              <option value="none">I have no regular help</option>
              <option value="limited">I have some help, but not enough</option>
              <option value="reliable">I have reliable help</option>
            </select>
          </label>
        </div>
        <p className="mobile-settings-hint">These answers are your own report. SolenOS will not assume that another family member is available unless they say so.</p>
      </details>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much detail should SolenOS show?</span>
        <select className="mobile-settings-input" value={responseLength} disabled={loading || saving} onChange={(event) => setResponseLength(event.target.value as typeof responseLength)}>
          <option value="short">Keep it short</option>
          <option value="standard">A helpful amount of detail</option>
          <option value="expanded">Explain things in more detail</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much should appear on each screen?</span>
        <select className="mobile-settings-input" value={interactionDensity} disabled={loading || saving} onChange={(event) => setInteractionDensity(event.target.value as typeof interactionDensity)}>
          <option value="reduced">Show less at a time</option>
          <option value="standard">Show the usual amount</option>
          <option value="expanded">Show more at a time</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How often should SolenOS bring up non-urgent reminders?</span>
        <select className="mobile-settings-input" value={reminderTolerance} disabled={loading || saving} onChange={(event) => setReminderTolerance(event.target.value as typeof reminderTolerance)}>
          <option value="low">Only when they are important</option>
          <option value="standard">When they are useful</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How often would you like an optional caregiver check-in?</span>
        <select className="mobile-settings-input" value={checkInFrequency} disabled={loading || saving} onChange={(event) => setCheckInFrequency(event.target.value as typeof checkInFrequency)}>
          <option value="never">Don't ask me</option>
          <option value="weekly">About once a week</option>
          <option value="when_needed">When I have reported that extra support may help</option>
        </select>
        <span className="mobile-settings-hint">When you choose weekly or when needed, SolenOS may show a quiet in-app check-in. It will not send notifications or monitor your activity.</span>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Is anything taking more effort than usual? (Optional)</span>
        <select className="mobile-settings-input" value={burdenSource} disabled={loading || saving} onChange={(event) => setBurdenSource(event.target.value as typeof burdenSource)}>
          <option value="">Skip this</option>
          <option value="night_supervision">Nighttime supervision</option>
          <option value="medication">Medication</option>
          <option value="appointments">Appointments</option>
          <option value="administration">Paperwork and organizing care</option>
          <option value="family_coordination">Coordinating family support</option>
          <option value="employment">Balancing work and caregiving</option>
          <option value="physical_care">Physical care</option>
          <option value="emotional_strain">Emotional strain</option>
          <option value="other">Something else</option>
        </select>
        {burdenSource && <select className="mobile-settings-input" value={burdenIntensity} disabled={loading || saving} onChange={(event) => setBurdenIntensity(event.target.value as typeof burdenIntensity)}>
          <option value="low">A little</option>
          <option value="moderate">A fair amount</option>
          <option value="high">A lot</option>
        </select>}
      </label>
      {revisions.some((item) => item.version < profile.revision_version && item.change_source === "explicit_preference") && <details className="mobile-settings-hint">
        <summary>Previous support preferences</summary>
        <ul>
          {revisions.filter((item) => item.version < profile.version && item.change_source === "explicit_preference").slice(0, 5).map((item) => (
            <li key={item.version} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginTop: "0.5rem" }}>
              <span>Saved version {item.version}</span>
              <Button variant="secondary" disabled={loading || saving} onClick={() => void restore(item.version)}>Restore</Button>
            </li>
          ))}
        </ul>
      </details>}
      <details className="mobile-settings-hint">
        <summary><strong>Measure how long a daily update takes</strong></summary>
        <p>This optional starting estimate helps compare the time a daily update used to take with later completed updates. It is your estimate, not a stopwatch measurement. Comparison requires optional improvement consent and at least three measured updates.</p>
        <label className="mobile-settings-label">Before using this update flow, how long did a typical update take?
          <select className="mobile-settings-input" value={baselineMinutes} disabled={loading || baselineSaving} onChange={(event) => setBaselineMinutes(event.target.value)}>
            <option value="1">About 1 minute</option>
            <option value="3">About 3 minutes</option>
            <option value="5">About 5 minutes</option>
            <option value="10">About 10 minutes</option>
            <option value="15">About 15 minutes</option>
            <option value="30">About 30 minutes</option>
          </select>
        </label>
        <Button variant="secondary" disabled={loading || baselineSaving} loading={baselineSaving} onClick={() => void saveDurationBaseline()}>Save my starting estimate</Button>
        {outcomes?.duration_comparisons.filter((item) => item.workflow === "daily_care" && item.task_key === "record_daily_update" && item.adaptation_version === profile.version).map((item) => <p key={item.task_key}>Your starting estimate: {Math.round(item.baseline_seconds / 60)} minutes. Under adaptation version {item.adaptation_version}, median elapsed time across {item.observed_sample_count} completed updates: {Math.round(item.observed_median_seconds / 60)} minutes. Difference: {item.difference_seconds >= 0 ? "shorter by " : "longer by "}{(Math.abs(item.difference_seconds) / 60).toFixed(1)} minutes. This is an elapsed-time comparison, not a measure of active work or proof of time saved.</p>)}
      </details>
      <details className="mobile-settings-hint" aria-label="Share your availability with family">
        <summary><strong>Share your availability with family</strong></summary>
        <div>
        <p>Let your care team know what help you can offer. Only you can confirm your availability. It is not a task assignment and expires after 7 days unless you confirm again.</p>
        <label className="mobile-settings-label">Your availability
          <select className="mobile-settings-input" value={availabilityStatus} disabled={loading || availabilitySaving} onChange={(event) => setAvailabilityStatus(event.target.value as typeof availabilityStatus)}>
            <option value="">Choose availability</option>
            <option value="available">Available</option>
            <option value="limited">Available with limits</option>
            <option value="unavailable">Not available right now</option>
          </select>
        </label>
        <label className="mobile-settings-label">Are you willing to help with this?
          <select className="mobile-settings-input" value={willingnessStatus} disabled={loading || availabilitySaving} onChange={(event) => setWillingnessStatus(event.target.value as typeof willingnessStatus)}>
            <option value="">Choose willingness</option>
            <option value="willing">Yes, I am willing</option>
            <option value="not_willing">No, I cannot take this on</option>
          </select>
        </label>
        <label className="mobile-settings-label">What kind of help?
          <select className="mobile-settings-input" value={availabilityScope} disabled={loading || availabilitySaving} onChange={(event) => setAvailabilityScope(event.target.value as typeof availabilityScope)}>
            <option value="general">General availability</option>
            <option value="daily_care">Daily care</option>
            <option value="medication">Medication</option>
            <option value="appointments">Appointments</option>
            <option value="documents">Documents and paperwork</option>
            <option value="supervision">Supervision</option>
            <option value="transport">Transport</option>
            <option value="other">Other help</option>
          </select>
        </label>
        <Button variant="secondary" disabled={loading || availabilitySaving || !availabilityStatus || !willingnessStatus} loading={availabilitySaving} onClick={() => void saveAvailability()}>Confirm my availability for 7 days</Button>
        {familyAvailability.some((item) => item.is_current && item.is_mine) && <Button variant="secondary" disabled={availabilitySaving} onClick={() => void withdrawAvailability()}>Withdraw my confirmation</Button>}
        {familyAvailability.length > 0 && <ul>
          {familyAvailability.slice(0, 6).map((item, index) => <li key={item.caregiver_id + "-" + item.support_scope + "-" + index}>
            {item.caregiver_label}: {item.is_current ? item.availability_status + "; " + (item.willingness_status === "willing" ? "willing to help" : "not willing to help") + "; until " + new Date(item.expires_at).toLocaleDateString() : item.report_status}
            {" · "}{item.support_scope.replace(/_/g, " ")}
          </li>)}
        </ul>}
        </div>
      </details>
      {family && <div className="mobile-settings-hint" aria-live="polite">
        <strong>Care team overview</strong>
        <p>{family.caregiver_count} caregivers are listed. Availability: {family.availability.available} available, {family.availability.limited} limited, {family.availability.unavailable} unavailable, {family.availability.unknown} unknown. Willingness: {family.willingness.willing} willing, {family.willingness.not_willing} not willing, {family.willingness.unknown} unknown.</p>
        <p>{family.responsibilities.explicitly_accepted} responsibilities are explicitly accepted; {family.responsibilities.pending_confirmation} still need confirmation; {family.responsibilities.identified_gaps} identified gaps; {family.responsibilities.ambiguous_or_conflicting} unclear or conflicting responsibilities.</p>
        <p>{family.interpretation}</p>
      </div>}
      {shouldOfferCheckIn && <div className="mobile-settings-hint" role="status">
        <p>Would a quick check-in about caregiving be useful? It is optional. You can skip it or change how often SolenOS asks.</p>
        <Button variant="secondary" disabled={feedbackSaving} onClick={() => void dismissCapacityCheckIn()}>Not now</Button>
      </div>}
      <details className="mobile-settings-hint">
        <summary><strong>How are you doing with caregiving? (Optional)</strong></summary>
        <p>You can share as much or as little as you want. SolenOS uses only the answers you choose to share. Skipping this has no effect on your access or care record.</p>
        <label className="mobile-settings-label">How emotionally exhausted have you felt?
          <select className="mobile-settings-input" value={wellbeing.emotional_exhaustion} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, emotional_exhaustion: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="none">Not at all</option><option value="mild">A little</option><option value="moderate">Moderately</option><option value="high">A lot</option><option value="severe">Extremely</option>
          </select>
        </label>
        <label className="mobile-settings-label">How manageable have things felt lately?
          <select className="mobile-settings-input" value={wellbeing.stress_overwhelm} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, stress_overwhelm: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="manageable">Manageable</option><option value="somewhat_overwhelmed">A little overwhelming</option><option value="overwhelmed">Overwhelming</option><option value="unable_to_manage">I feel unable to manage it</option>
          </select>
        </label>
        <label className="mobile-settings-label">How confident do you feel handling the care responsibilities?
          <select className="mobile-settings-input" value={wellbeing.care_confidence} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, care_confidence: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="confident">Confident</option><option value="mostly_confident">Mostly confident</option><option value="uncertain">I have some doubts</option><option value="low">I don't feel confident</option>
          </select>
        </label>
        <label className="mobile-settings-label">How well do you feel you understand the person's condition?
          <select className="mobile-settings-input" value={wellbeing.condition_understanding} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, condition_understanding: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="understands">I understand it</option><option value="some_questions">I have some questions</option><option value="uncertain">I'm unsure about parts of it</option><option value="needs_explanation">I need more explanation</option>
          </select>
        </label>
        <label className="mobile-settings-label">How difficult are your current responsibilities to manage?
          <select className="mobile-settings-input" value={wellbeing.responsibility_difficulty} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, responsibility_difficulty: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="manageable">Manageable</option><option value="difficult">Difficult</option><option value="very_difficult">Very difficult</option><option value="unmanageable">I can't manage them as they are</option>
          </select>
        </label>
        <label className="mobile-settings-label">Would some time away from caregiving or extra help be useful?
          <select className="mobile-settings-input" value={wellbeing.respite_need} disabled={loading || feedbackSaving} onChange={(event) => setWellbeing((current) => ({ ...current, respite_need: event.target.value }))}>
            <option value="unknown">Prefer not to say</option><option value="not_needed">Not right now</option><option value="would_help">It would help</option><option value="needed">I need it</option><option value="urgent">I need help urgently</option>
          </select>
        </label>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Button variant="secondary" disabled={loading || feedbackSaving} loading={feedbackSaving} onClick={() => void saveWellbeingCheckIn()}>Save optional check-in</Button>
          {latestCapacityReport && <Button variant="secondary" disabled={loading || feedbackSaving} onClick={() => void correctLatestCapacityReport()}>Correct latest check-in using selected answers</Button>}
          {latestCapacityReport && <Button variant="secondary" disabled={loading || feedbackSaving} onClick={() => void withdrawLatestCapacityReport()}>Withdraw latest check-in</Button>}
        </div>
        {responsibilityEstimates && <details className="mobile-settings-hint">
        <summary><strong>Estimate the time your care responsibilities take</strong></summary>
        <p>These are your estimates, not tracked or observed time. Task time and supervision are kept separate because they may overlap. Joint responsibilities are not divided unless you explicitly report an allocation.</p>
        {responsibilityEstimates.items.length === 0 ? <p>No current responsibilities are assigned to your caregiver profile.</p> : <>
          <label className="mobile-settings-label">Which responsibility would you like to estimate?
            <select className="mobile-settings-input" value={selectedResponsibilityId} disabled={loading || estimateSaving} onChange={(event) => {
              setSelectedResponsibilityId(event.target.value);
              setTaskMinutes("");
              setTaskOccurrences("");
              setSupervisionHours("");
              setAllocationPercent("");
            }}>
              {responsibilityEstimates.items.map((item) => <option key={item.responsibility_id} value={item.responsibility_id}>{item.responsibility_type}{item.acceptance_status !== "explicit" ? " — not yet explicitly accepted" : ""}</option>)}
            </select>
          </label>
          {responsibilityEstimates.items.filter((item) => item.responsibility_id === selectedResponsibilityId).map((item) => <div key={item.responsibility_id}>
            <p>{item.estimate_status === "stale" ? "Your last estimate is older than 45 days and is not included in current workload totals. Update it below if it still reflects your situation." : item.estimate_status === "reported" ? `Current estimate: ${item.is_joint ? item.estimate?.allocated_weekly_minutes ?? "Your share not quantified" : item.estimate?.estimated_weekly_minutes ?? "Not specified"} task minutes per week for your share; ${item.estimate?.supervision_hours_per_week ?? "Not specified"} separately reported supervision hours per week` : item.estimate_status === "withdrawn" ? "Previous estimate withdrawn" : "No time estimate reported"}.</p>
            {item.is_joint && <p>This is a joint responsibility. SolenOS does not assume what share belongs to you.</p>}
            {item.acceptance_status !== "explicit" && <p>This responsibility is not explicitly accepted. Its estimate is shown separately and is not proof that you agreed to own it.</p>}
            {(item.estimate_status === "reported" || item.estimate_status === "stale") && <Button variant="secondary" disabled={estimateSaving} onClick={() => void withdrawResponsibilityEstimate(item.responsibility_id)}>Withdraw estimate</Button>}
          </div>)}
          {responsibilityEstimates.items.find((item) => item.responsibility_id === selectedResponsibilityId)?.is_joint && <label className="mobile-settings-label">What share of this task do you personally cover? (0–100%)
            <input className="mobile-settings-input" inputMode="decimal" type="number" min="0" max="100" step="1" value={allocationPercent} disabled={estimateSaving} onChange={(event) => setAllocationPercent(event.target.value)} placeholder="e.g. 50" />
          </label>}
          <label className="mobile-settings-label">Minutes each time (optional)
            <input className="mobile-settings-input" inputMode="numeric" type="number" min="1" max="1440" value={taskMinutes} disabled={estimateSaving} onChange={(event) => setTaskMinutes(event.target.value)} placeholder="e.g. 20" />
          </label>
          <label className="mobile-settings-label">How many times per week? (required with task minutes)
            <input className="mobile-settings-input" inputMode="decimal" type="number" min="0" max="168" step="0.25" value={taskOccurrences} disabled={estimateSaving} onChange={(event) => setTaskOccurrences(event.target.value)} placeholder="e.g. 7" />
          </label>
          <label className="mobile-settings-label">Separate supervision hours per week (optional)
            <input className="mobile-settings-input" inputMode="decimal" type="number" min="0" max="168" step="0.25" value={supervisionHours} disabled={estimateSaving} onChange={(event) => setSupervisionHours(event.target.value)} placeholder="e.g. 4" />
          </label>
          <Button variant="secondary" disabled={loading || estimateSaving || !selectedResponsibilityId} loading={estimateSaving} onClick={() => void saveResponsibilityEstimate()}>Save time estimate</Button>
        </>}
        {responsibilityEstimates.partial && <p>The responsibility or estimate list is partial. Reload before relying on totals.</p>}
      </details>}
      {appointmentCoverage && <details className="mobile-settings-hint">
        <summary><strong>Request temporary respite support</strong></summary>
        <p>Send a time-limited request to another authorized caregiver. It remains a request until they accept. Completion is reported by the assigned caregiver and is not independently verified.</p>
        {!appointmentCoverage.can_manage_handoffs ? <p>You do not have permission to create caregiver handoffs.</p> :
          appointmentCoverage.caregiver_options.filter((option) => !option.is_me && option.can_manage_handoffs).length === 0 ? <p>No other authorized caregiver with permission to accept handoffs is available in this care team yet.</p> : <>
            <label className="mobile-settings-label">Ask
              <select className="mobile-settings-input" value={appointmentAssignees["__respite__"] ?? ""} disabled={respiteSaving} onChange={(event) => setAppointmentAssignees((current) => ({ ...current, __respite__: event.target.value }))}>
                {appointmentCoverage.caregiver_options.filter((option) => !option.is_me && option.can_manage_handoffs).map((option) => <option key={option.caregiver_profile_id} value={option.caregiver_profile_id}>{option.label} ({option.relationship})</option>)}
              </select>
            </label>
            <label className="mobile-settings-label">What support is needed?
              <select className="mobile-settings-input" value={respiteSupportScope} disabled={respiteSaving} onChange={(event) => setRespiteSupportScope(event.target.value as typeof respiteSupportScope)}>
                <option value="night_supervision">Night supervision</option>
                <option value="daily_care">Daily care</option>
                <option value="personal_care">Personal care</option>
                <option value="medication_support">Medication support</option>
                <option value="transport">Transport</option>
                <option value="appointment_support">Appointment support</option>
                <option value="other">Other support</option>
              </select>
            </label>
            <label className="mobile-settings-label">How many hours?
              <input className="mobile-settings-input" type="number" min="1" max="168" step="1" value={respiteDurationHours} disabled={respiteSaving} onChange={(event) => setRespiteDurationHours(event.target.value)} />
            </label>
            <label className="mobile-settings-label">When should it start?
              <input className="mobile-settings-input" type="datetime-local" value={respiteStartTime} disabled={respiteSaving} onChange={(event) => setRespiteStartTime(event.target.value)} />
            </label>
            <Button variant="secondary" disabled={respiteSaving || !respiteStartTime || !appointmentAssignees["__respite__"]} loading={respiteSaving} onClick={() => void submitRespiteRequest()}>Send respite request</Button>
          </>}
        {appointmentCoverage.respite_requests.length > 0 && <div>
          <strong>Respite requests</strong>
          <ul>
            {appointmentCoverage.respite_requests.map((request) => <li key={request.id}>
              {request.direction === "incoming" ? `From ${request.from_label}` : `To ${request.to_label}`} — {request.support_scope.replace(/_/g, " ")} for {request.planned_duration_hours} hours
              {request.effective_time ? ` starting ${new Date(request.effective_time).toLocaleString()}` : ""}
              {" — "}{respiteRequestStatusLabel(request)}
              {request.can_respond && <>
                <Button variant="secondary" disabled={respiteSaving} onClick={() => void respondRespiteRequest(request.id, "accept")}>Accept</Button>
                <Button variant="secondary" disabled={respiteSaving} onClick={() => void respondRespiteRequest(request.id, "decline")}>Decline</Button>
              </>}
              {request.can_complete && <Button variant="secondary" disabled={respiteSaving} onClick={() => void completeRespiteSupport(request.id)}>Mark respite complete</Button>}
            </li>)}
          </ul>
        </div>}
      </details>}
      {appointmentCoverage && <details className="mobile-settings-hint">
        <summary><strong>Appointment coverage and backup support</strong></summary>
        <p>A caregiver is listed only after a specific role is assigned. A request is not confirmed until the assigned person accepts. Creating an appointment does not mean its creator will attend. When someone marks their part complete, that is their report, not independent verification.</p>
        {appointmentCoverage.items.length === 0 ? <p>No upcoming appointments were found in the next 90 days.</p> : <ul>
          {appointmentCoverage.items.map((appointment) => <li key={appointment.appointment_id} className="mb-3">
            <strong>{appointment.title}</strong>
            <p>{appointment.scheduled_at ? new Date(appointment.scheduled_at).toLocaleString() : "Appointment date or time not recorded"}</p>
            <p>{appointmentCoverageStatusLabel(appointment.coverage_status)}</p>
            {appointment.coverage_records.length > 0 && <ul>
              {appointment.coverage_records.map((record) => <li key={record.coverage_event_id}>
                {record.caregiver_label}: {record.coverage_role.replace(/_/g, " ")} — {record.status}
                {record.is_mine && record.status === "proposed" && <>
                  <Button variant="secondary" disabled={appointmentCoverageSaving} onClick={() => void respondAppointmentCoverage(appointment.appointment_id, record.coverage_event_id, "accepted")}>Accept</Button>
                  <Button variant="secondary" disabled={appointmentCoverageSaving} onClick={() => void respondAppointmentCoverage(appointment.appointment_id, record.coverage_event_id, "declined")}>Decline</Button>
                </>}
                {record.is_mine && record.status === "accepted" && <>
                  <Button variant="secondary" disabled={appointmentCoverageSaving} onClick={() => void completeAppointmentCoverageRecord(appointment.appointment_id, record.coverage_event_id)}>Mark my part complete</Button>
                  <Button variant="secondary" disabled={appointmentCoverageSaving} onClick={() => void withdrawAppointmentCoverageRecord(appointment.appointment_id, record.coverage_event_id)}>Withdraw</Button>
                </>}
              </li>)}
            </ul>}
            {appointmentCoverage.can_manage_responsibilities && appointmentCoverage.caregiver_options.length > 0 && <div>
              <label className="mobile-settings-label">Assign a caregiver for a specific role
                <select className="mobile-settings-input" value={appointmentAssignees[appointment.appointment_id] ?? ""} disabled={appointmentCoverageSaving} onChange={(event) => setAppointmentAssignees((current) => ({ ...current, [appointment.appointment_id]: event.target.value }))}>
                  {appointmentCoverage.caregiver_options.map((option) => <option key={option.caregiver_profile_id} value={option.caregiver_profile_id}>{option.label}{option.is_me ? " (you)" : ""}</option>)}
                </select>
              </label>
              <label className="mobile-settings-label">Coverage role
                <select className="mobile-settings-input" value={appointmentCoverageRole} disabled={appointmentCoverageSaving} onChange={(event) => setAppointmentCoverageRole(event.target.value as typeof appointmentCoverageRole)}>
                  <option value="attend">Attend</option>
                  <option value="transport">Transport</option>
                  <option value="preparation">Preparation</option>
                  <option value="follow_up">Follow-up</option>
                  <option value="supervision">Supervision</option>
                </select>
              </label>
              <Button variant="secondary" disabled={appointmentCoverageSaving || !appointmentAssignees[appointment.appointment_id]} onClick={() => void requestAppointmentCoverage(appointment.appointment_id)}>Send request</Button>
            </div>}
          </li>)}
        </ul>}
        {appointmentCoverage.partial && <p>This list is partial. Reload before treating it as a complete coverage view.</p>}
      </details>}
      {capacityAssessment && <div role="status" className="mobile-settings-hint">
          <strong>What SolenOS can currently understand</strong>
          <p>{capacityAssessment.state === "insufficient_information" ? "There isn't enough recent information for an assessment. No assumptions have been made." : capacityAssessment.state === "no_current_pressure_reported" ? "Your recent answers do not report current capacity pressure. This is not a clinical assessment." : capacityAssessment.state === "support_or_information_need_reported" ? "Your answers suggest that an explanation or more confidence may help. That does not mean your caregiving arrangement is unsustainable." : capacityAssessment.state === "emerging_pressure" ? "One area of difficulty has been reported. Would practical support help?" : capacityAssessment.state === "increasing_strain" ? "More than one area of difficulty, or a repeated concern, has been reported. Consider whether some practical support would help." : "Several serious or repeated difficulties have been reported. It may be worth discussing additional support or respite."}</p>
          <p>This is based only on your voluntary answers, not app activity or psychological monitoring. Missing answers are not treated as recovery.</p>
          {capacityAssessment.care_demand_reconciliation && <div>
            <strong>Care-demand cross-check</strong>
            <p>{capacityAssessment.care_demand_reconciliation.state === "reported_pressure_with_unresolved_coverage" ? "Your reported pressure overlaps with unresolved care coverage records. The records do not prove that every task is being performed." : capacityAssessment.care_demand_reconciliation.state === "reported_pressure_with_assigned_care_demands" ? "Your reported pressure overlaps with recorded care responsibilities or unresolved tasks." : capacityAssessment.care_demand_reconciliation.state === "reported_pressure_without_confirmed_demand_rows" ? "You reported pressure, but the available care records do not show confirmed demand. Missing records do not mean there is no work." : capacityAssessment.care_demand_reconciliation.state === "unresolved_coverage_without_current_pressure_report" ? "Some care coverage remains unresolved in the records, even though current pressure was not reported." : capacityAssessment.care_demand_reconciliation.state === "assigned_demands_without_current_pressure_report" ? "Care responsibilities or open tasks are recorded. They are not evidence of strain by themselves." : "There is not enough recorded care-demand evidence to compare with your report."}</p>
            <p>Recorded unresolved tasks: {capacityAssessment.care_demand_reconciliation.assigned_unresolved_open_loops}; high or urgent: {capacityAssessment.care_demand_reconciliation.high_or_urgent_open_loops}; accepted responsibilities: {capacityAssessment.care_demand_reconciliation.explicitly_accepted_responsibilities}; unresolved coverage gaps: {capacityAssessment.care_demand_reconciliation.open_or_partially_covered_responsibility_gaps}; pending handoffs from you: {capacityAssessment.care_demand_reconciliation.pending_outgoing_handoffs}; pending appointment coverage: {capacityAssessment.care_demand_reconciliation.pending_appointment_coverage}; accepted appointment roles: {capacityAssessment.care_demand_reconciliation.accepted_appointment_coverage_count_as_demand}.</p>
            {capacityAssessment.care_demand_reconciliation.partial && <p>This cross-check is partial because some care history is outside the bounded review window.</p>}
            <p>It is a record-based cross-check, not a workload score, diagnosis, or proof that recorded tasks were completed.</p>
          </div>}
          {Object.entries(capacityAssessment.dimensions).some(([, item]) => item.status === "reported") && <div>
            <strong>What SolenOS understood from your answers</strong>
            {Object.entries(capacityAssessment.dimensions)
              .filter(([, item]) => item.status === "reported" && item.latest_value)
              .map(([key, item]) => <p key={key}>{CAPACITY_DIMENSION_LABELS[key] ?? key}: {formatCapacityDimensionValue(key, item.latest_value as string)}{item.occurred_at ? ` — reported ${new Date(item.occurred_at).toLocaleDateString()}` : ""}</p>)}
            <p>You can correct or withdraw your latest check-in below.</p>
          </div>}
          {capacityAssessment.evidence.partial && <p>Only part of the available report history was assessed.</p>}
          {capacityAssessment.care_coordination && <div>
            <strong>Care-team coverage information</strong>
            <p>{capacityAssessment.care_coordination.responsibilities.explicitly_accepted} responsibilities are explicitly accepted; {capacityAssessment.care_coordination.responsibilities.pending_confirmation} await confirmation; {capacityAssessment.care_coordination.responsibilities.unassigned} are unassigned; {capacityAssessment.care_coordination.responsibilities.identified_gaps} are identified as gaps; {capacityAssessment.care_coordination.responsibilities.ambiguous_or_conflicting} are unclear or conflicting.</p>
            {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities && <div>
              <p>Your current assigned responsibilities: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.in_scope}. Explicitly accepted: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.explicitly_accepted}; awaiting confirmation: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.unconfirmed}; inferred but not accepted: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.inferred_not_accepted}; joint assignments: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.joint_assignments}.</p>
              <p>
                Caregiver-estimated task time: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.known_task_weekly_minutes == null ? "not yet quantified" : `${capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.known_task_weekly_minutes} minutes per week`}; separate supervision: {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.known_supervision_hours_weekly == null ? "not yet quantified" : `${capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.known_supervision_hours_weekly} hours per week`}. Task time has been estimated for {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.task_time_estimated_responsibilities ?? 0} responsibilities; supervision for {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.supervision_estimated_responsibilities ?? 0}. Missing estimates are not treated as zero workload. These are caregiver estimates, not measured time, and may overlap. {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.time_demand_reason}
              </p>
              {capacityAssessment.care_coordination.authenticated_caregiver_responsibilities.history_truncated && <p>Your responsibility history is partial.</p>}
            </div>}
            <p>Reported family availability: {capacityAssessment.care_coordination.availability.available} available, {capacityAssessment.care_coordination.availability.limited} limited, {capacityAssessment.care_coordination.availability.unavailable} unavailable, {capacityAssessment.care_coordination.availability.unknown} unknown.</p>
            {capacityAssessment.care_coordination.handoffs && <p>Handoffs involving you in the last 90 days: {capacityAssessment.care_coordination.handoffs.accepted_outgoing} accepted from you, {capacityAssessment.care_coordination.handoffs.accepted_incoming} accepted to you, {capacityAssessment.care_coordination.handoffs.pending_outgoing + capacityAssessment.care_coordination.handoffs.pending_incoming} still awaiting confirmation, and {capacityAssessment.care_coordination.handoffs.rejected_or_failed} rejected or failed.</p>}
            {capacityAssessment.care_coordination.appointment_coverage && <p>
              Appointment coverage assigned to you: {capacityAssessment.care_coordination.appointment_coverage.accepted} accepted, {capacityAssessment.care_coordination.appointment_coverage.pending} awaiting your response, {capacityAssessment.care_coordination.appointment_coverage.declined} declined, and {capacityAssessment.care_coordination.appointment_coverage.completed} marked complete. {capacityAssessment.care_coordination.appointment_coverage.appointments_with_unknown_time} related appointments have no recorded date or time. Appointment creation does not make someone the attendee; only explicit accepted coverage is counted. {capacityAssessment.care_coordination.appointment_coverage.interpretation}
            </p>}
            {typeof capacityAssessment.care_coordination.open_or_partially_covered_responsibility_gaps === "number" && <p>{capacityAssessment.care_coordination.open_or_partially_covered_responsibility_gaps} responsibility coverage gaps are currently open or only partly covered.</p>}
            <p>{capacityAssessment.care_coordination.interpretation}</p>
            {(capacityAssessment.care_coordination.responsibility_data_truncated || capacityAssessment.care_coordination.availability_data_truncated || capacityAssessment.care_coordination.handoffs?.history_truncated) && <p>The care-team information is partial and may omit records.</p>}
          </div>}
        </div>}
      </details>
      <Button onClick={() => void save()} disabled={loading || saving || Boolean(error)} loading={saving}>Save support preferences</Button>
      <details className="mobile-settings-hint">
        <summary><strong>Is recording a daily update taking less effort?</strong></summary>
        <div>
        <p>Compare with the effort it took when you started using this update flow. This is your own report, linked to your current adaptation settings, not a clinical measure. You can check in again as your circumstances change.</p>
        <label className="mobile-settings-label">How does it feel now?
          <select className="mobile-settings-input" value={effortChange} disabled={loading || feedbackSaving} onChange={(event) => setEffortChange(event.target.value as typeof effortChange)}>
            <option value="much_less">Much less effort</option>
            <option value="a_little_less">A little less effort</option>
            <option value="about_the_same">About the same</option>
            <option value="a_little_more">A little more effort</option>
            <option value="much_more">Much more effort</option>
            <option value="not_sure">I'm not sure</option>
          </select>
        </label>
        <Button variant="secondary" disabled={loading || feedbackSaving} loading={feedbackSaving} onClick={() => void saveEffortCheckIn()}>Save effort check-in</Button>
        {outcomes && <p>Effort check-ins in the last 90 days: {outcomes.effort_observations_90d}. Less effort: {(outcomes.effort_change_distribution_90d.much_less || 0) + (outcomes.effort_change_distribution_90d.a_little_less || 0)}. About the same: {outcomes.effort_change_distribution_90d.about_the_same || 0}. More effort: {(outcomes.effort_change_distribution_90d.a_little_more || 0) + (outcomes.effort_change_distribution_90d.much_more || 0)}. These are caregiver reports, not proof that SolenOS caused a change.</p>}
        {outcomes && <p>For your current settings version ({profile.version}): less effort {((outcomes.effort_change_by_adaptation_version_90d[String(profile.version)]?.much_less || 0) + (outcomes.effort_change_by_adaptation_version_90d[String(profile.version)]?.a_little_less || 0))}, about the same {outcomes.effort_change_by_adaptation_version_90d[String(profile.version)]?.about_the_same || 0}, more effort {((outcomes.effort_change_by_adaptation_version_90d[String(profile.version)]?.a_little_more || 0) + (outcomes.effort_change_by_adaptation_version_90d[String(profile.version)]?.much_more || 0))}.</p>}
        </div>
      </details>
      <div className="mobile-settings-hint">
        <strong>Is SolenOS making things easier to manage?</strong>
        <p>This is optional. Your answer helps us understand whether these changes are useful.</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Button variant={feedback === "helpful" ? "primary" : "secondary"} disabled={loading || feedbackSaving} onClick={() => void sendFeedback("helpful")}>Yes, it helps</Button>
          <Button variant={feedback === "not_helpful" ? "primary" : "secondary"} disabled={loading || feedbackSaving} onClick={() => void sendFeedback("not_helpful")}>Not yet</Button>
        </div>
      </div>
      {render()}
    </section>
  );
}
