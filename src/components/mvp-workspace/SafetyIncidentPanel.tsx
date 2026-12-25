"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, patchJSON, postJSON } from "@/api/client";

type IncidentStatus = "open" | "under_review" | "action_planned" | "monitoring" | "resolved" | "dismissed";
type SupervisionReview = {
  review_id?: string;
  supervision_need: string;
  coverage_status: string;
  left_alone_outcome: string;
  coverage_window_start?: string | null;
  coverage_window_end?: string | null;
  context?: string | null;
  review_status?: string;
  reported_by_caregiver_id?: string;
  reported_by_label?: string | null;
  recorded_at?: string;
};
type FollowUp = {
  follow_up_id: string;
  next_step: string;
  status: string;
  assigned_to?: string | null;
  created_by_caregiver_id?: string | null;
  due_at?: string | null;
  status_note?: string | null;
  related_supervision_review_id?: string | null;
  assignment_note?: string | null;
  owner_access_status?: string;
  source_review_state?: string;
  linked_evidence?: Array<{ evidence_id: string; state: string }>;
};
type CaregiverOption = { id: string; name: string; relationship?: string | null };
type EvidenceOption = {
  id: string;
  label: string;
};
type SafetyFinding = {
  category: string;
  observation_count: number;
  fall_report_count?: number | null;
  near_fall_report_count?: number | null;
  distinct_event_days: number;
  recurrence_status: string;
  caregiver_review_required: boolean;
  records_truncated?: boolean;
  records: Array<{
    source_passage?: string | null;
    observer_label?: string | null;
    observer_caregiver_id?: string | null;
    reported_by_label?: string | null;
    reported_by_caregiver_id?: string | null;
    created_by_caregiver_id?: string | null;
    recorded_by_caregiver_id?: string | null;
    evidence_ids?: string[];
    reported_at?: string | null;
    source_report_times?: Array<{ evidence_id: string; reported_at?: string | null }>;
    event_subtypes?: string[];
    occurred_at?: string | null;
    recorded_at?: string | null;
    classification_status?: string;
  }>;
};
type SafetyIntelligence = {
  findings: SafetyFinding[];
  incomplete_source_families?: string[];
  source_coverage?: Record<string, string>;
  incident_patterns?: Array<{
    category: string;
    incident_count: number;
    active_incident_count: number;
    unresolved_incident_count: number;
    distinct_event_days: number;
    first_event_date?: string | null;
    latest_event_date?: string | null;
    event_date_unknown_count: number;
    recurrence_status: string;
    caregiver_review_required: boolean;
    records: Array<{
      incident_id: string;
      summary?: string | null;
      reported_by_caregiver_id?: string | null;
      reported_by_label?: string | null;
      recorded_at?: string | null;
      event_date?: string | null;
      status?: string;
    }>;
    records_truncated?: boolean;
  }>;
  incident_workflow?: {
    incidents?: SafetyIncident[];
    active_incident_count?: number;
    unresolved_incident_count?: number;
    monitoring_incident_count?: number;
  };
  downstream_review_signals?: {
    adaptation_review_candidates?: Array<{
      incident_id: string;
      category: string;
      reason?: string;
      reported_supervision_gaps?: Array<{ coverage_status?: string; left_alone_outcome?: string }>;
    }>;
    coordination_follow_up_candidates?: Array<{
      incident_id: string;
      open_follow_up_count?: number;
      awaiting_follow_up_acceptance_count?: number;
      blocked_follow_up_count?: number;
      unassigned_follow_up_count?: number;
      ineligible_follow_up_owner_count?: number;
      follow_up_owner_reassignment_required?: boolean;
      supervision_coverage_review_required?: boolean;
      journal_integrity_status?: string;
    }>;
    supervision_report_variances?: Array<{
      incident_id: string;
      status: string;
      comparison_basis?: string;
      review_ids?: string[];
      overlap_start?: string;
      overlap_end?: string;
      differences?: Record<string, Array<{
        caregiver_id: string;
        reporter_label?: string | null;
        reported_value: string;
        context?: string | null;
        event_occurred_at?: string | null;
        coverage_window_start?: string | null;
        coverage_window_end?: string | null;
      }>>;
    }>;
  };
  domain_coverage?: {
    coverage_status?: string;
    domains_without_matching_records?: string[];
    absence_of_records_means_safe?: boolean;
  };
  history?: { history_truncated?: boolean };
  limitations?: string[];
};
type SafetyIncident = {
  id: string;
  category: string;
  summary: string;
  created_at?: string | null;
  created_by_caregiver_id?: string | null;
  created_by_label?: string | null;
  recorded_by_caregiver_id?: string | null;
  reported_by_caregiver_id?: string | null;
  reported_by_label?: string | null;
  status: IncidentStatus;
  event_occurred_at?: string | null;
  event_time_precision?: string;
  source_review_state?: string;
  journal_integrity_status?: string;
  journal_integrity_warning_count?: number;
  hazard_mitigation?: { status?: string; action_taken?: string } | null;
  current_supervision_reviews?: SupervisionReview[];
  supervision_reviews?: SupervisionReview[];
  follow_ups?: FollowUp[];
  updated_at?: string | null;
};

const CATEGORIES = [
  ["fall_or_near_fall", "Fall or near-fall"],
  ["wandering_or_getting_lost", "Wandering or getting lost"],
  ["mobility_or_transfer_change", "Change in moving around or transferring"],
  ["environmental_hazard", "Hazard at home or outside"],
  ["supervision_or_left_alone", "Concern about being left alone"],
  ["injury_or_physical_harm", "Injury or physical harm"],
  ["other_unsafe_situation", "Another unsafe situation"],
] as const;

const STATUS_LABELS: Record<string, string> = {
  open: "Needs review",
  under_review: "Being reviewed",
  action_planned: "Next step planned",
  monitoring: "Being monitored",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function toIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function findingRecordsTruncated(intelligence: SafetyIntelligence): boolean {
  return intelligence.findings.some((finding) => finding.records_truncated);
}

function formatWhen(value?: string | null): string {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time not recorded" : date.toLocaleString();
}

export default function SafetyIncidentPanel({ personId }: { personId: string }) {
  const [incidents, setIncidents] = useState<SafetyIncident[]>([]);
  const [intelligence, setIntelligence] = useState<SafetyIntelligence | null>(null);
  const [intelligenceError, setIntelligenceError] = useState("");
  const [caregivers, setCaregivers] = useState<CaregiverOption[]>([]);
  const [currentCaregiverId, setCurrentCaregiverId] = useState("");
  const [followUpAccessError, setFollowUpAccessError] = useState("");
  const [followUpFor, setFollowUpFor] = useState<string | null>(null);
  const [followUpStep, setFollowUpStep] = useState("");
  const [followUpAssignee, setFollowUpAssignee] = useState("");
  const [followUpDue, setFollowUpDue] = useState("");
  const [followUpRelatedReviewId, setFollowUpRelatedReviewId] = useState("");
  const [followUpNotes, setFollowUpNotes] = useState<Record<string, string>>({});
  const [reassignTo, setReassignTo] = useState<Record<string, string>>({});
  const [reassignNote, setReassignNote] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<string>("fall_or_near_fall");
  const [summary, setSummary] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventPrecision, setEventPrecision] = useState<"unknown" | "date_only">("unknown");
  const [reporterKind, setReporterKind] = useState<"self" | "family_member" | "healthcare_professional" | "other" | "unsure">("unsure");
  const [reporterLabel, setReporterLabel] = useState("");
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const [supersedesReviewId, setSupersedesReviewId] = useState<string | null>(null);
  const [supervisionNeed, setSupervisionNeed] = useState("unknown");
  const [coverageStatus, setCoverageStatus] = useState("unknown");
  const [leftAloneOutcome, setLeftAloneOutcome] = useState("unknown");
  const [windowStart, setWindowStart] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const [context, setContext] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [mitigationFor, setMitigationFor] = useState<string | null>(null);
  const [mitigationAction, setMitigationAction] = useState("");
  const [mitigationStatus, setMitigationStatus] = useState("planned");
  const [mitigationNote, setMitigationNote] = useState("");
  const [evidenceOptions, setEvidenceOptions] = useState<EvidenceOption[]>([]);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const session = await ensureAnonymousSession();
      if (!session.person?.id || session.person.id !== personId) {
        throw new Error("The selected care record does not match this session.");
      }
      setCurrentCaregiverId(session.caregiver?.id || "");
      let incidentHistoryLoaded = false;
      try {
        const projection = await getJSON(
          `/safety/vulnerability-intelligence/${encodeURIComponent(personId)}?limit=2000`,
        );
        if (!projection || !Array.isArray(projection.findings)) {
          throw new Error("The safety assessment response was incomplete.");
        }
        setIntelligence(projection as SafetyIntelligence);
        setIntelligenceError("");
        if (Array.isArray(projection.incident_workflow?.incidents)) {
          setIncidents(projection.incident_workflow.incidents as SafetyIncident[]);
          incidentHistoryLoaded = true;
        }
      } catch {
        setIntelligence(null);
        setIntelligenceError("Saved safety reports could not all be checked. This is not a clear safety result.");
      }
      if (!incidentHistoryLoaded) {
        const response = await getJSON(
          `/safety/incidents/${encodeURIComponent(personId)}?include_closed=true`,
        );
        if (!response || !Array.isArray(response.incidents)) {
          throw new Error("Safety incident history could not be read.");
        }
        setIncidents(response.incidents as SafetyIncident[]);
      }
      try {
        const caregiverResponse = await getJSON(
          `/safety/caregivers/${encodeURIComponent(personId)}`,
        );
        setCaregivers(Array.isArray(caregiverResponse?.caregivers) ? caregiverResponse.caregivers : []);
        setFollowUpAccessError("");
      } catch {
        setCaregivers([]);
        setFollowUpAccessError("Caregiver assignment is not available in this session. Check caregiver access before assigning follow-up.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Safety information could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [personId]);

  useEffect(() => { void load(); }, [load]);

  function openNewSupervisionReview(incidentId: string) {
    setReviewFor(incidentId);
    setSupersedesReviewId(null);
    setSupervisionNeed("unknown");
    setCoverageStatus("unknown");
    setLeftAloneOutcome("unknown");
    setWindowStart("");
    setWindowEnd("");
    setContext("");
  }

  function openSupervisionCorrection(incidentId: string, review: SupervisionReview) {
    setReviewFor(incidentId);
    setSupersedesReviewId(review.review_id || null);
    setSupervisionNeed(review.supervision_need || "unknown");
    setCoverageStatus(review.coverage_status || "unknown");
    setLeftAloneOutcome(review.left_alone_outcome || "unknown");
    setWindowStart(toLocalInput(review.coverage_window_start));
    setWindowEnd(toLocalInput(review.coverage_window_end));
    setContext(review.context || "");
  }

  async function createIncident() {
    if (!summary.trim()) {
      setError("Describe what happened or what felt unsafe.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await postJSON(`/safety/incidents/${encodeURIComponent(personId)}`, {
        category,
        summary: summary.trim(),
        event_occurred_at: eventPrecision === "date_only" && eventDate ? eventDate : null,
        event_time_precision: eventPrecision === "date_only" && eventDate ? "date_only" : "unknown",
        reporter_kind: reporterKind,
        reporter_label: reporterLabel.trim() || null,
        evidence_ids: [],
      });
      setSummary("");
      setEventDate("");
      setEventPrecision("unknown");
      setReporterKind("unsure");
      setReporterLabel("");
      setNotice("Safety concern saved to this Care Record.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The safety concern could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function recordSupervisionReview(incidentId: string) {
    if (Boolean(windowStart) !== Boolean(windowEnd)) {
      setError("Enter both the start and end of the period, or leave both blank.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "record_supervision_review",
        supersedes_review_id: supersedesReviewId,
        supervision_need: supervisionNeed,
        coverage_status: coverageStatus,
        left_alone_outcome: leftAloneOutcome,
        coverage_window_start: toIso(windowStart),
        coverage_window_end: toIso(windowEnd),
        context: context.trim(),
        evidence_ids: [],
      });
      setReviewFor(null);
      setSupersedesReviewId(null);
      setWindowStart("");
      setWindowEnd("");
      setContext("");
      setNotice("Supervision report saved. It remains a caregiver report, not an independently verified assessment.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The supervision report could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function openMitigation(incidentId: string) {
    setMitigationFor(incidentId);
    setMitigationAction("");
    setMitigationStatus("planned");
    setMitigationNote("");
    setSelectedEvidenceIds([]);
    setEvidenceOptions([]);
    setError("");
    try {
      const rows = await getJSON(
        `/care-continuity/assertions/${encodeURIComponent(personId)}?limit=200`,
      );
      const options: EvidenceOption[] = [];
      if (Array.isArray(rows)) {
        for (const row of rows as Array<{ id?: string; asserted_value?: string; source_text?: string; assertion_status?: string; epistemic_state?: string; field?: string; subject_type?: string; evidence_ids?: string[] }>) {
          if (!["accepted", "caregiver_reviewed"].includes(row.assertion_status || "") || !["reported", "observed", "verified"].includes(row.epistemic_state || "") || !["care_observation", "hazard_mitigation"].includes(row.field || "") || !["person", "environment", "home", "safety"].includes(row.subject_type || "") || !Array.isArray(row.evidence_ids)) continue;
          const label = (row.asserted_value || row.source_text || "Saved care information").trim();
          for (const id of row.evidence_ids) {
            if (typeof id === "string" && id && !options.some((item) => item.id === id)) {
              options.push({ id, label: label.slice(0, 180) });
            }
          }
        }
      }
      setEvidenceOptions(options);
    } catch {
      setEvidenceOptions([]);
      setError("Saved care sources could not be loaded. You can still record a planned or in-progress change.");
    }
  }

  async function saveMitigation(incidentId: string) {
    if (!mitigationAction.trim()) {
      setError("Describe what was changed or what is being done.");
      return;
    }
    if (mitigationStatus === "verified_complete" && (!mitigationNote.trim() || selectedEvidenceIds.length === 0)) {
      setError("To mark a hazard fix as checked, add a note and select at least one saved care source.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "record_hazard_mitigation",
        action_taken: mitigationAction.trim(),
        status: mitigationStatus,
        verification_note: mitigationNote.trim(),
        evidence_ids: mitigationStatus === "verified_complete" ? selectedEvidenceIds : [],
      });
      setMitigationFor(null);
      setMitigationAction("");
      setMitigationStatus("planned");
      setMitigationNote("");
      setSelectedEvidenceIds([]);
      setNotice("Hazard update saved. A reported fix is kept separate from a checked fix.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The hazard update could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function recordFollowUp(incidentId: string) {
    if (!followUpStep.trim()) {
      setError("Describe the next step that needs to happen.");
      return;
    }
    if (!followUpAssignee) {
      setError("Choose the caregiver who should receive this follow-up.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "record_follow_up",
        next_step: followUpStep.trim(),
        assigned_to: followUpAssignee,
        related_supervision_review_id: followUpRelatedReviewId || null,
        due_at: toIso(followUpDue),
        evidence_ids: [],
      });
      setFollowUpFor(null);
      setFollowUpStep("");
      setFollowUpDue("");
      setFollowUpRelatedReviewId("");
      setNotice("Follow-up assigned. The caregiver must open this Care Record and accept it before work begins; no automatic handoff is sent.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The follow-up could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function updateFollowUp(incidentId: string, followUp: FollowUp, status: string) {
    const note = (followUpNotes[followUp.follow_up_id] || "").trim();
    if (["completed", "blocked", "cancelled"].includes(status) && !note) {
      setError("Add a note before completing, blocking or cancelling this follow-up.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "update_follow_up",
        follow_up_id: followUp.follow_up_id,
        status,
        note: note || null,
      });
      setNotice("Follow-up updated.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The follow-up could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function reassignFollowUp(incidentId: string, followUp: FollowUp) {
    const ownerId = reassignTo[followUp.follow_up_id] || "";
    const note = (reassignNote[followUp.follow_up_id] || "").trim();
    if (!ownerId || !note) {
      setError("Choose a new caregiver and explain why the follow-up is being reassigned.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "reassign_follow_up",
        follow_up_id: followUp.follow_up_id,
        assigned_to: ownerId,
        assignment_note: note,
      });
      setNotice("Follow-up reassigned. The new caregiver must accept it before work begins.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The follow-up could not be reassigned.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(incident: SafetyIncident, status: IncidentStatus) {
    const note = (resolutionNotes[incident.id] || "").trim();
    if (["resolved", "dismissed"].includes(status) && !note) {
      setError("Add a note before resolving or dismissing this concern.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incident.id)}`, {
        action: "change_status",
        status,
        resolution_note: note || null,
      });
      setNotice("Safety concern updated.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The safety concern could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 border-t border-[var(--border)] pt-4" aria-labelledby="safety-incidents-heading">
      <div className="mb-3">
        <h3 id="safety-incidents-heading" className="text-base font-semibold text-[var(--text)]">Safety concerns and follow-up</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Record falls, wandering, hazards, injuries and supervision concerns. A missing report does not mean the person is safe.
        </p>
      </div>

      {error ? <p role="alert" className="mb-3 text-sm text-red-700">{error}</p> : null}
      {notice ? <p role="status" className="mb-3 text-sm text-[var(--text)]">{notice}</p> : null}

      <div className="grid gap-3 rounded-xl border border-[var(--border)] p-3">
        <h4 className="text-sm font-semibold text-[var(--text)]">Record a safety concern</h4>
        <label className="grid gap-1 text-sm text-[var(--text)]">
          What happened or what felt unsafe?
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-[var(--text)]">
          Describe what happened
          <textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={3} maxLength={2000} placeholder="Use your own words. Include what you saw, what was reported, or what remains uncertain." className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-[var(--text)]">
            Event date, if known
            <input type="date" value={eventDate} onChange={(event) => { setEventDate(event.target.value); setEventPrecision(event.target.value ? "date_only" : "unknown"); }} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
          </label>
          <p className="self-end text-xs text-[var(--muted)]">Leave the date blank if you do not know it. The date you save this is not substituted for the event date.</p>
        </div>
        <section aria-labelledby="safety-incident-reporter-heading" className="grid gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
          <h4 id="safety-incident-reporter-heading" className="text-sm font-semibold text-[var(--text)]">Who first noticed or reported this?</h4>
          <label htmlFor="safety-incident-reporter-kind" className="text-sm text-[var(--text)]">Choose the original reporter, if known</label>
          <select
            id="safety-incident-reporter-kind"
            value={reporterKind}
            onChange={(event) => { setReporterKind(event.target.value as typeof reporterKind); setReporterLabel(""); }}
            disabled={busy}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          >
            <option value="unsure">I’m not sure / I’m passing this on</option>
            <option value="self">I noticed this myself</option>
            <option value="family_member">Another family member</option>
            <option value="healthcare_professional">A healthcare professional</option>
            <option value="other">Someone else</option>
          </select>
          {reporterKind !== "self" && reporterKind !== "unsure" ? (
            <input
              aria-label="Reporter name or description (optional)"
              value={reporterLabel}
              onChange={(event) => setReporterLabel(event.target.value.slice(0, 120))}
              maxLength={120}
              placeholder="Name or description (optional)"
              disabled={busy}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
          ) : null}
          <p className="text-xs leading-relaxed text-[var(--muted)]">The person saving this safety concern is recorded separately from the person who first noticed or reported it.</p>
        </section>
        <div>
          <button type="button" onClick={() => void createIncident()} disabled={busy || !summary.trim()} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Saving…" : "Save safety concern"}
          </button>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-[var(--border)] p-3">
        <h4 className="text-sm font-semibold text-[var(--text)]">Patterns in saved care information</h4>
        {intelligenceError ? <p role="alert" className="mt-2 text-sm text-amber-800">{intelligenceError}</p> : null}
        {!intelligenceError && intelligence ? (
          <>
            {intelligence.findings.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted)]">No matching safety reports were found in the records checked. This does not mean no safety concerns exist.</p>
            ) : (
              <div className="mt-2 space-y-3">
                {intelligence.findings.map((finding) => (
                  <div key={finding.category} className="border-t border-[var(--border)] pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm text-[var(--text)]">{CATEGORIES.find(([value]) => value === finding.category)?.[1] || finding.category.replaceAll("_", " ")}</strong>
                      <span className="text-xs text-[var(--muted)]">{finding.observation_count} saved report{finding.observation_count === 1 ? "" : "s"} · {finding.distinct_event_days} event day{finding.distinct_event_days === 1 ? "" : "s"}</span>
                    </div>
                    {finding.category === "fall_or_near_fall"
                      && typeof finding.fall_report_count === "number"
                      && typeof finding.near_fall_report_count === "number" ? (
                      <p className="mt-1 text-xs font-medium text-[var(--text)]">
                        {finding.fall_report_count} reported fall{finding.fall_report_count === 1 ? "" : "s"} · {finding.near_fall_report_count} reported near-fall{finding.near_fall_report_count === 1 ? "" : "s"}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {finding.recurrence_status === "repeated_on_distinct_days" ? "Reports on more than one event day" : finding.recurrence_status === "single_observed_day" ? "Reports on one event day" : "Event dates are not known"}
                      {finding.caregiver_review_required ? " · Caregiver review needed" : ""}
                    </p>
                    {finding.records.slice(-3).map((record, index) => {
                      const observerId = record.observer_caregiver_id;
                      const observerName = observerId === currentCaregiverId
                        ? "You"
                        : caregivers.find((caregiver) => caregiver.id === observerId)?.name
                          || record.observer_label
                          || (observerId ? "Another caregiver" : "Not recorded");
                      const reportedById = record.reported_by_caregiver_id;
                      const reportedByName = reportedById === currentCaregiverId
                        ? "You"
                        : caregivers.find((caregiver) => caregiver.id === reportedById)?.name
                          || record.reported_by_label
                          || (reportedById ? "Another caregiver" : "Not recorded");
                      const recorderId = record.recorded_by_caregiver_id || record.created_by_caregiver_id;
                      const recorderName = recorderId === currentCaregiverId
                        ? "You"
                        : caregivers.find((caregiver) => caregiver.id === recorderId)?.name
                          || (recorderId ? "Another caregiver" : "Not recorded");
                      const sourceReportTimes = (record.source_report_times || [])
                        .map((source) => source.reported_at)
                        .filter((value): value is string => Boolean(value));
                      const reportTimeLabel = record.reported_at
                        ? formatWhen(record.reported_at)
                        : sourceReportTimes.length
                          ? sourceReportTimes.map(formatWhen).join(", ")
                          : "Not recorded";
                      return (
                        <div key={index} className="mt-2 rounded-lg bg-[var(--surface)] p-2 text-xs text-[var(--text)]">
                          <p>{record.source_passage || "Source text not available"}</p>
                          {record.event_subtypes?.length ? (
                            <p className="mt-1 font-medium text-[var(--text)]">
                              {record.event_subtypes.map((kind) => kind === "near_fall" ? "Near-fall" : kind === "fall" ? "Fall" : kind.replaceAll("_", " ")).join(" · ")}
                            </p>
                          ) : null}
                          <p className="mt-1 text-[var(--muted)]">Reported by: {reportedByName} · First noticed by: {observerName} · Saved by: {recorderName} · Event: {formatWhen(record.occurred_at)} · Reported: {reportTimeLabel} · Saved: {formatWhen(record.recorded_at)}</p>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            {findingRecordsTruncated(intelligence) ? <p className="mt-2 text-xs text-amber-800">Some matching reports were omitted from this view.</p> : null}
            {intelligence.domain_coverage?.domains_without_matching_records?.length ? (
              <p className="mt-2 text-xs text-[var(--muted)]">No matching reports in the checked records for: {intelligence.domain_coverage.domains_without_matching_records.join(", ").replaceAll("_", " ")}. This is missing information, not proof of safety.</p>
            ) : null}
            {intelligence.incomplete_source_families?.length ? (
              <p role="status" className="mt-2 text-xs text-amber-800">
                Some care information could not be checked for this review. The findings may be incomplete; do not treat missing results as confirmation that no concern exists.
              </p>
            ) : null}
            {intelligence.history?.history_truncated ? <p className="mt-2 text-xs text-amber-800">Only part of the available history was checked. Earlier reports may not be shown here.</p> : null}
          </>
        ) : null}
        <p className="mt-2 text-xs text-[var(--muted)]">These are source-matched reports, not a clinical risk score or prediction. No matching report does not establish that the person is safe.</p>
      </div>

      {followUpAccessError ? <p className="mt-2 text-xs text-[var(--muted)]">{followUpAccessError}</p> : null}
      {!followUpAccessError && caregivers.length === 0 ? <p className="mt-2 text-xs text-[var(--muted)]">No caregiver is available to receive a follow-up yet. Add or link a caregiver before assigning safety work.</p> : null}
      {!intelligenceError && (intelligence?.incident_patterns?.length || 0) > 0 ? (
        <div className="mt-3 rounded-xl border border-[var(--border)] p-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">Patterns across safety incident reports</h4>
          <p className="mt-1 text-xs text-[var(--muted)]">Repeated reports are counted by distinct event dates, not by how many times the same event was entered. Approximate and unknown dates are not treated as confirmed recurrence.</p>
          {intelligence?.incident_patterns?.map((pattern) => (
            <div key={pattern.category} className="mt-3 border-t border-[var(--border)] pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-[var(--text)]">{CATEGORIES.find(([value]) => value === pattern.category)?.[1] || pattern.category.replaceAll("_", " ")}</strong>
                <span className="text-xs text-[var(--muted)]">{pattern.incident_count} report(s) · {pattern.active_incident_count} active</span>
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                {pattern.recurrence_status === "repeated_on_distinct_days" ? `Reported on ${pattern.distinct_event_days} different event days` : pattern.recurrence_status === "single_observed_day" ? "Reported on one event day" : "Event dates are not known well enough to assess recurrence"}
                {pattern.event_date_unknown_count ? ` · ${pattern.event_date_unknown_count} report(s) without a reliable event date` : ""}
                {pattern.caregiver_review_required ? " · Source review needed" : ""}
              </p>
              {pattern.records.slice(-3).map((record) => (
                <p key={record.incident_id} className="mt-1 text-xs text-[var(--text)]">{record.summary} · {record.event_date || "Event date unknown"} · {record.status?.replaceAll("_", " ") || "Status unknown"} · Reported by {record.reported_by_label || caregivers.find((item) => item.id === record.reported_by_caregiver_id)?.name || "Caregiver"} · Saved {formatWhen(record.recorded_at)}</p>
              ))}
              {pattern.records_truncated ? <p className="mt-1 text-xs text-amber-800">Some reports are not shown in this view.</p> : null}
            </div>
          ))}
        </div>
      ) : null}

      {!intelligenceError && intelligence?.incident_workflow ? (
        <div className="mt-3 rounded-xl border border-[var(--border)] p-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">Incident follow-through</h4>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {intelligence.incident_workflow.active_incident_count || 0} active · {intelligence.incident_workflow.unresolved_incident_count || 0} needing review or a next step · {intelligence.incident_workflow.monitoring_incident_count || 0} being monitored
          </p>
          {(intelligence.downstream_review_signals?.adaptation_review_candidates?.length || 0) > 0 ? (
            <div className="mt-3 border-t border-[var(--border)] pt-2">
              <strong className="text-sm text-[var(--text)]">Support needs to review</strong>
              <p className="mt-1 text-xs text-[var(--muted)]">These reports may affect the type or amount of support needed. A caregiver must review them; no care plan is changed automatically.</p>
              {intelligence.downstream_review_signals?.adaptation_review_candidates?.map((candidate) => (
                <p key={candidate.incident_id} className="mt-1 text-xs text-[var(--text)]">
                  {CATEGORIES.find(([value]) => value === candidate.category)?.[1] || "Safety concern"}
                  {candidate.reported_supervision_gaps?.length ? ` · ${candidate.reported_supervision_gaps.length} reported supervision gap(s)` : ""}
                </p>
              ))}
            </div>
          ) : null}
          {(intelligence.downstream_review_signals?.coordination_follow_up_candidates || []).some((item) => (
            (item.open_follow_up_count || 0) > 0 || item.follow_up_owner_reassignment_required || item.supervision_coverage_review_required
          )) ? (
            <div className="mt-3 border-t border-[var(--border)] pt-2">
              <strong className="text-sm text-[var(--text)]">Coordination still needed</strong>
              {(intelligence.downstream_review_signals?.coordination_follow_up_candidates || []).filter((item) => (
                (item.open_follow_up_count || 0) > 0 || item.follow_up_owner_reassignment_required || item.supervision_coverage_review_required
              )).map((item) => (
                <p key={item.incident_id} className="mt-1 text-xs text-[var(--text)]">
                  {item.open_follow_up_count || 0} open follow-up(s)
                  {item.awaiting_follow_up_acceptance_count ? ` · ${item.awaiting_follow_up_acceptance_count} awaiting acceptance` : ""}
                  {item.blocked_follow_up_count ? ` · ${item.blocked_follow_up_count} blocked` : ""}
                  {item.follow_up_owner_reassignment_required ? " · owner access needs review" : ""}
                  {item.supervision_coverage_review_required ? " · supervision coverage needs review" : ""}
                </p>
              ))}
            </div>
          ) : null}
          {(intelligence.downstream_review_signals?.supervision_report_variances?.length || 0) > 0 ? (
            <div className="mt-3 border-t border-[var(--border)] pt-2 text-xs text-amber-800">
              <p>Reports differ for {(intelligence.downstream_review_signals?.supervision_report_variances?.length || 0)} comparable supervision period(s). Review both accounts; SolenOS has not chosen one as correct.</p>
              {intelligence.downstream_review_signals?.supervision_report_variances?.map((variance, index) => (
                <div key={variance.review_ids?.join("-") || index} className="mt-2">
                  <p>
                    {variance.overlap_start === variance.overlap_end
                      ? `Reported date: ${variance.overlap_start}`
                      : `Period: ${formatWhen(variance.overlap_start)} to ${formatWhen(variance.overlap_end)}`}
                  </p>
                  {Object.entries(variance.differences || {}).map(([field, reports]) => (
                    <div key={field} className="mt-1">
                      <p className="font-medium">{field.replaceAll("_", " ")}</p>
                      {reports.map((report, reportIndex) => (
                        <p key={reportIndex} className="ml-2">
                          {report.reporter_label || caregivers.find((item) => item.id === report.caregiver_id)?.name || "Caregiver"} reported: {report.reported_value}
                          {report.context ? ` · Context: ${report.context}` : ""}
                          {report.coverage_window_start && report.coverage_window_end ? ` · Their reported period: ${formatWhen(report.coverage_window_start)} to ${formatWhen(report.coverage_window_end)}` : report.event_occurred_at ? ` · Event: ${formatWhen(report.event_occurred_at)}` : ""}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-[var(--text)]">Saved safety concerns</h4>
        <button type="button" className="text-sm font-medium text-[var(--accent)] underline underline-offset-2" onClick={() => void load()} disabled={loading || busy}>Refresh</button>
      </div>
      {loading ? <p role="status" className="mt-2 text-sm text-[var(--muted)]">Loading safety history…</p> : null}
      {!loading && incidents.length === 0 ? <p className="mt-2 text-sm text-[var(--muted)]">No safety concerns have been recorded here yet. This is not a confirmation that no concerns exist.</p> : null}

      <div className="mt-2 space-y-3">
        {incidents.map((incident) => {
          const supervision = Array.isArray(incident.current_supervision_reviews)
            ? incident.current_supervision_reviews
            : incident.supervision_reviews || [];
          const latest = supervision[supervision.length - 1];
          const closed = ["resolved", "dismissed"].includes(incident.status);
          const integrityBlocked = incident.journal_integrity_status === "review_required";
          const actionable = !closed && !integrityBlocked;
          const hasOpenFollowUps = (incident.follow_ups || []).some(
            (item) => !["completed", "cancelled"].includes(item.status),
          );
          const supervisionGapReviews = supervision.filter(
            (item) => item.coverage_status === "gap" || item.left_alone_outcome === "unsafe_situation_reported",
          );
          const completedLinkedReviewIds = new Set(
            (incident.follow_ups || [])
              .filter((item) => item.status === "completed" && item.related_supervision_review_id)
              .map((item) => item.related_supervision_review_id as string),
          );
          const hasUnaddressedSupervisionGaps = supervisionGapReviews.some(
            (item) => !item.review_id || !completedLinkedReviewIds.has(item.review_id),
          );
          const hasSupervisionVariance = Boolean(
            intelligence?.downstream_review_signals?.supervision_report_variances?.some(
              (item) => item.incident_id === incident.id,
            ),
          );
          const hasStaleSources = incident.source_review_state === "review_required";
          const canResolve = !integrityBlocked
            && !hasOpenFollowUps
            && !hasUnaddressedSupervisionGaps
            && !hasSupervisionVariance
            && !hasStaleSources
            && (incident.category !== "environmental_hazard" || (
              incident.hazard_mitigation?.status === "verified_complete"
              && incident.source_review_state === "linked_sources_current"
            ));
          return (
            <article key={incident.id} className="rounded-xl border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--muted)]">{CATEGORIES.find(([value]) => value === incident.category)?.[1] || "Safety concern"}</p>
                  <p className="mt-1 text-sm font-medium text-[var(--text)]">{incident.summary}</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">Reported by: {incident.reported_by_caregiver_id === currentCaregiverId ? "You" : incident.reported_by_label || (incident.reported_by_caregiver_id ? "Another caregiver" : "Not recorded")} · Saved by: {incident.created_by_caregiver_id === currentCaregiverId ? "You" : incident.created_by_label || caregivers.find((item) => item.id === incident.created_by_caregiver_id)?.name || "Not recorded"} · Event: {formatWhen(incident.event_occurred_at)} · Saved: {formatWhen(incident.created_at)} · Last updated: {formatWhen(incident.updated_at)}</p>
                </div>
                <span className="rounded-full border border-[var(--border)] px-2 py-1 text-xs text-[var(--text)]">{STATUS_LABELS[incident.status] || incident.status}</span>
              </div>
              {incident.journal_integrity_status === "review_required" ? <p role="alert" className="mt-2 text-xs text-amber-800">Part of this safety history could not be read reliably. {incident.journal_integrity_warning_count || 0} journal issue(s) were found. Do not rely on this record as complete.</p> : null}
              {incident.source_review_state === "review_required" ? <p className="mt-2 text-xs text-amber-800">Some linked information needs to be checked again before it can support a current conclusion.</p> : null}
              {hasOpenFollowUps && !closed ? <p className="mt-2 text-xs text-[var(--muted)]">Complete or cancel open follow-ups before resolving this concern.</p> : null}
              {hasUnaddressedSupervisionGaps && !closed ? <p className="mt-2 text-xs text-[var(--muted)]">Each reported supervision gap needs a completed follow-up linked to that specific report before this concern can be resolved.</p> : null}
              {hasSupervisionVariance && !closed ? <p className="mt-2 text-xs text-amber-800">Caregiver reports differ for an overlapping supervision period. Correct or reconcile the reports before resolving this concern.</p> : null}
              {incident.category === "environmental_hazard" ? (
                <div className="mt-2">
                  <p className="text-xs text-[var(--muted)]">
                    {incident.hazard_mitigation?.status === "verified_complete" && incident.source_review_state === "review_required"
                      ? "Previously marked verified; linked care information now needs review before relying on that result."
                      : `Hazard mitigation: ${incident.hazard_mitigation?.status?.replaceAll("_", " ") || "not recorded"}.`} A reported fix is not the same as a checked fix.
                  </p>
                  {actionable ? <button type="button" disabled={busy} onClick={() => void openMitigation(incident.id)} className="mt-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Record hazard update</button> : null}
                </div>
              ) : null}
              {latest ? (
                <div className="mt-2 rounded-lg bg-[var(--surface)] p-2 text-xs text-[var(--text)]">
                  <strong>Latest supervision report:</strong> {latest.supervision_need.replaceAll("_", " ")} · {latest.coverage_status.replaceAll("_", " ")} · {latest.left_alone_outcome.replaceAll("_", " ")} · Reported by {latest.reported_by_label || caregivers.find((item) => item.id === latest.reported_by_caregiver_id)?.name || "Caregiver"}{latest.recorded_at ? ` · Saved ${formatWhen(latest.recorded_at)}` : ""}
                  {latest.coverage_window_start && latest.coverage_window_end ? <p className="mt-1 text-[var(--muted)]">Period: {formatWhen(latest.coverage_window_start)} – {formatWhen(latest.coverage_window_end)}</p> : null}
                  {latest.review_id ? <button type="button" disabled={busy} onClick={() => openSupervisionCorrection(incident.id, latest)} className="mt-2 text-xs font-medium text-[var(--accent)] underline underline-offset-2">Correct this report</button> : null}
                </div>
              ) : null}
              {incident.follow_ups?.length ? (
                <div className="mt-2 space-y-2">
                  {incident.follow_ups.map((followUp) => {
                    const assignedToMe = followUp.assigned_to === currentCaregiverId;
                    const creatorOrOwner = followUp.created_by_caregiver_id === currentCaregiverId || assignedToMe;
                    const ownerName = caregivers.find((item) => item.id === followUp.assigned_to)?.name || "Caregiver";
                    return (
                      <div key={followUp.follow_up_id} className="rounded-lg bg-[var(--surface)] p-2 text-xs text-[var(--text)]">
                        <p className="font-medium">{followUp.next_step}</p>
                        <p className="mt-1 text-[var(--muted)]">Assigned to {ownerName} · {followUp.status.replaceAll("_", " ")}{followUp.due_at ? ` · Due ${formatWhen(followUp.due_at)}` : ""}</p>
                        {followUp.status_note ? <p className="mt-1">{followUp.status_note}</p> : null}
                        {followUp.source_review_state === "review_required" ? <p role="status" className="mt-2 text-amber-800">The information supporting this step needs to be checked again. It cannot be accepted, started or completed until its source is current.</p> : null}
                        {actionable && assignedToMe && followUp.source_review_state !== "review_required" && followUp.status === "awaiting_acceptance" ? <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "accepted")} className="mt-2 rounded-lg border border-[var(--border)] px-2 py-1">Accept follow-up</button> : null}
                        {actionable && assignedToMe && followUp.source_review_state !== "review_required" && followUp.status === "accepted" ? <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "in_progress")} className="mt-2 rounded-lg border border-[var(--border)] px-2 py-1">Start</button> : null}
                        {actionable && assignedToMe && followUp.source_review_state !== "review_required" && ["accepted", "in_progress"].includes(followUp.status) ? (
                          <div className="mt-2 grid gap-2">
                            <input value={followUpNotes[followUp.follow_up_id] || ""} onChange={(event) => setFollowUpNotes((current) => ({ ...current, [followUp.follow_up_id]: event.target.value }))} maxLength={2000} placeholder="What happened? Add a note to complete or block this step." className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs" />
                            <div className="flex flex-wrap gap-2">
                              <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "completed")} className="rounded-lg border border-[var(--border)] px-2 py-1">Complete</button>
                              <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "blocked")} className="rounded-lg border border-[var(--border)] px-2 py-1">Blocked</button>
                            </div>
                          </div>
                        ) : null}
                        {actionable && assignedToMe && followUp.status === "blocked" ? <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "in_progress")} className="mt-2 rounded-lg border border-[var(--border)] px-2 py-1">Resume</button> : null}
                        {actionable && ["inactive_or_ineligible", "unassigned"].includes(followUp.owner_access_status || "") && !["completed", "cancelled"].includes(followUp.status) ? (
                          <div className="mt-2 grid gap-2">
                            <p className="text-amber-800">{followUp.owner_access_status === "unassigned" ? "No caregiver is assigned to this follow-up yet." : "This caregiver no longer has the access needed to accept this follow-up."}</p>
                            <label className="grid gap-1">Choose a new caregiver
                              <select value={reassignTo[followUp.follow_up_id] || ""} onChange={(event) => setReassignTo((current) => ({ ...current, [followUp.follow_up_id]: event.target.value }))} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs">
                                <option value="">Choose a caregiver</option>
                                {caregivers.filter((item) => item.id !== followUp.assigned_to).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                              </select>
                            </label>
                            <input value={reassignNote[followUp.follow_up_id] || ""} onChange={(event) => setReassignNote((current) => ({ ...current, [followUp.follow_up_id]: event.target.value }))} maxLength={1000} placeholder="Why is this being reassigned?" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs" />
                            <button type="button" disabled={busy} onClick={() => void reassignFollowUp(incident.id, followUp)} className="rounded-lg border border-[var(--border)] px-2 py-1">Reassign follow-up</button>
                          </div>
                        ) : null}
                        {actionable && creatorOrOwner && !["completed", "cancelled"].includes(followUp.status) ? (
                          <div className="mt-2">
                            <input value={followUpNotes[followUp.follow_up_id] || ""} onChange={(event) => setFollowUpNotes((current) => ({ ...current, [followUp.follow_up_id]: event.target.value }))} maxLength={2000} placeholder="Reason for cancelling, if needed" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs" />
                            <button type="button" disabled={busy} onClick={() => void updateFollowUp(incident.id, followUp, "cancelled")} className="mt-2 rounded-lg border border-[var(--border)] px-2 py-1">Cancel follow-up</button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {actionable && incident.status === "open" ? <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "under_review")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Start review</button> : null}
                {actionable && incident.status !== "monitoring" ? <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "monitoring")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Monitor</button> : null}
                {actionable && canResolve ? (
                  <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "resolved")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Resolve</button>
                ) : null}
                {closed && !integrityBlocked ? <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "open")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Reopen</button> : null}
                {!closed ? <button type="button" disabled={busy} onClick={() => reviewFor === incident.id ? setReviewFor(null) : openNewSupervisionReview(incident.id)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Add supervision review</button> : null}
                {actionable && !followUpAccessError && caregivers.length > 0 ? <button type="button" disabled={busy} onClick={() => { if (followUpFor === incident.id) { setFollowUpFor(null); } else { setFollowUpFor(incident.id); setFollowUpStep(""); setFollowUpDue(""); setFollowUpAssignee(currentCaregiverId); const gapReview = [...supervision].reverse().find((item) => item.coverage_status === "gap" || item.left_alone_outcome === "unsafe_situation_reported"); setFollowUpRelatedReviewId(gapReview?.review_id || latest?.review_id || ""); } }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Add follow-up</button> : null}
              </div>
              {actionable && canResolve ? (
                <label className="mt-2 grid gap-1 text-xs text-[var(--muted)]">
                  Resolution note
                  <input value={resolutionNotes[incident.id] || ""} onChange={(event) => setResolutionNotes((current) => ({ ...current, [incident.id]: event.target.value }))} maxLength={2000} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" placeholder="What changed or was checked?" />
                </label>
              ) : null}
              {actionable && followUpFor === incident.id ? (
                <div className="mt-3 grid gap-2 rounded-lg border border-[var(--border)] p-3">
                  <h5 className="text-sm font-semibold text-[var(--text)]">Agree the next step</h5>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">What needs to happen?
                    <textarea value={followUpStep} onChange={(event) => setFollowUpStep(event.target.value)} rows={2} maxLength={1200} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Who should take this step?
                    <select value={followUpAssignee} onChange={(event) => setFollowUpAssignee(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="">Choose a caregiver</option>
                      {caregivers.map((caregiver) => <option key={caregiver.id} value={caregiver.id}>{caregiver.name} {caregiver.relationship ? `· ${caregiver.relationship}` : ""}</option>)}
                    </select>
                  </label>
                  {supervision.some((item) => item.coverage_status === "gap" || item.left_alone_outcome === "unsafe_situation_reported") ? (
                    <label className="grid gap-1 text-xs text-[var(--muted)]">Which supervision report does this step address?
                      <select value={followUpRelatedReviewId} onChange={(event) => setFollowUpRelatedReviewId(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                        <option value="">Choose the report this step addresses</option>
                        {supervision.filter((item) => item.review_id && (item.coverage_status === "gap" || item.left_alone_outcome === "unsafe_situation_reported")).map((item) => <option key={item.review_id} value={item.review_id}>{item.coverage_status.replaceAll("_", " ")} · {item.left_alone_outcome.replaceAll("_", " ")} · {formatWhen(item.recorded_at)}</option>)}
                      </select>
                    </label>
                  ) : null}
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Due time (optional)
                    <input type="datetime-local" value={followUpDue} onChange={(event) => setFollowUpDue(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <p className="text-xs text-[var(--muted)]">The assigned caregiver must open this Care Record and accept before work begins. SolenOS does not assume availability or send an automatic handoff.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !followUpAssignee || !followUpStep.trim() || (supervision.some((item) => item.coverage_status === "gap" || item.left_alone_outcome === "unsafe_situation_reported") && !followUpRelatedReviewId)} onClick={() => void recordFollowUp(incident.id)} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white">Assign follow-up</button>
                    <button type="button" disabled={busy} onClick={() => setFollowUpFor(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Cancel</button>
                  </div>
                </div>
              ) : null}
              {actionable && mitigationFor === incident.id ? (
                <div className="mt-3 grid gap-2 rounded-lg border border-[var(--border)] p-3">
                  <h5 className="text-sm font-semibold text-[var(--text)]">What has been done about this hazard?</h5>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Change or action
                    <textarea value={mitigationAction} onChange={(event) => setMitigationAction(event.target.value)} rows={2} maxLength={2000} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Progress
                    <select value={mitigationStatus} onChange={(event) => setMitigationStatus(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="planned">Planned</option>
                      <option value="in_progress">In progress</option>
                      <option value="reported_complete">Reported complete — not checked yet</option>
                      <option value="not_effective">Did not fix the hazard</option>
                      <option value="verified_complete">Checked and supported by saved care information</option>
                    </select>
                  </label>
                  {mitigationStatus === "verified_complete" ? (
                    <>
                      <label className="grid gap-1 text-xs text-[var(--muted)]">What was checked?
                        <textarea value={mitigationNote} onChange={(event) => setMitigationNote(event.target.value)} rows={2} maxLength={2000} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                      </label>
                      <p className="text-xs text-[var(--muted)]">Select a saved, accepted care source that supports the check. If the source is not here, first save and accept the relevant update in Daily Care or the Care Record.</p>
                      {evidenceOptions.length ? evidenceOptions.map((option) => (
                        <label key={option.id} className="flex items-start gap-2 text-xs text-[var(--text)]">
                          <input type="checkbox" checked={selectedEvidenceIds.includes(option.id)} onChange={(event) => setSelectedEvidenceIds((current) => event.target.checked ? [...current, option.id] : current.filter((id) => id !== option.id))} />
                          <span>{option.label}</span>
                        </label>
                      )) : <p className="text-xs text-amber-800">No accepted source with a linked record is available. Do not mark this fix as checked yet.</p>}
                    </>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !mitigationAction.trim() || (mitigationStatus === "verified_complete" && (!mitigationNote.trim() || selectedEvidenceIds.length === 0))} onClick={() => void saveMitigation(incident.id)} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white">Save hazard update</button>
                    <button type="button" disabled={busy} onClick={() => setMitigationFor(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Cancel</button>
                  </div>
                </div>
              ) : null}
              {actionable && reviewFor === incident.id ? (
                <div className="mt-3 grid gap-2 rounded-lg border border-[var(--border)] p-3">
                  <h5 className="text-sm font-semibold text-[var(--text)]">{supersedesReviewId ? "Correct the supervision report" : "What is known about supervision?"}</h5>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Supervision needed
                    <select value={supervisionNeed} onChange={(event) => setSupervisionNeed(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure</option><option value="independent">Can be alone</option><option value="periodic_check_ins">Needs check-ins</option><option value="continuous_presence">Needs someone nearby</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Was someone available?
                    <select value={coverageStatus} onChange={(event) => setCoverageStatus(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure</option><option value="confirmed">Yes, as planned</option><option value="unconfirmed">Not confirmed</option><option value="gap">There was a gap</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">What happened when left alone?
                    <select value={leftAloneOutcome} onChange={(event) => setLeftAloneOutcome(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure / not recorded</option><option value="no_concern_reported">No concern reported</option><option value="concern_reported">A concern was reported</option><option value="unsafe_situation_reported">An unsafe situation was reported</option>
                    </select>
                  </label>
                  <p className="text-xs text-[var(--muted)]">Optional: record the period this report covers. Both times must be supplied together. A correction keeps the earlier report in history but replaces it for current review.</p>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Period starts
                    <input type="datetime-local" value={windowStart} onChange={(event) => setWindowStart(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Period ends
                    <input type="datetime-local" value={windowEnd} onChange={(event) => setWindowEnd(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Anything else to add? (optional)
                    <textarea value={context} onChange={(event) => setContext(event.target.value)} rows={2} maxLength={1200} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void recordSupervisionReview(incident.id)} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white">Save supervision review</button>
                    <button type="button" disabled={busy} onClick={() => setReviewFor(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Cancel</button>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-[var(--muted)]">
        These records help the family keep track of what was reported and what still needs checking. They do not predict falls, diagnose a condition or replace urgent local help when someone may be in immediate danger.
      </p>
    </section>
  );
}
